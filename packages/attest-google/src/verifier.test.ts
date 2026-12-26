import {
  AttestDependencyError,
  computeClientHash,
  encodeClientHashBase64,
  evaluatePolicy,
  require,
  resolvePolicy,
} from "@attest-toolkit/core";
import { describe, expect, it } from "vitest";
import {
  createPlayIntegrityDecodeHooks,
  verifyAndroidToken,
  type PlayIntegrityPayload,
} from "./verifier.js";

async function computeClientHashHex(
  method: string,
  path: string,
  nonce: string,
  body: Uint8Array,
): Promise<string> {
  const hash = await computeClientHash(method, path, nonce, body);
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

describe("A6 — Android mapping (K4, K5)", () => {
  const cfg = { packageName: "com.example.bank", cloudProjectNumber: "1", maxTokenAgeSec: 60 };
  const body = new TextEncoder().encode("{}");
  const input = { token: "t", method: "POST", path: "/transfer", nonce: "n1", bodyBytes: body };

  async function payload(
    o: {
      device?: string[];
      app?: string;
      pkg?: string;
      hash?: string;
      appsDetected?: string[];
    } = {},
  ): Promise<PlayIntegrityPayload> {
    const good = encodeClientHashBase64(await computeClientHash("POST", "/transfer", "n1", body));
    return {
      requestDetails: {
        timestampMillis: String(Date.now()),
        requestHash: o.hash ?? good,
        requestPackageName: o.pkg ?? cfg.packageName,
      },
      appIntegrity: {
        appRecognitionVerdict: o.app ?? "PLAY_RECOGNIZED",
        packageName: cfg.packageName,
      },
      deviceIntegrity: { deviceRecognitionVerdict: o.device ?? ["MEETS_DEVICE_INTEGRITY"] },
      ...(o.appsDetected
        ? { environmentDetails: { appAccessRiskVerdict: { appsDetected: o.appsDetected } } }
        : {}),
    };
  }
  const hooks = (p: PlayIntegrityPayload) => ({ decodeToken: async () => p });

  it("a basic device is trusted and passes require({ device: ['basic','standard','strong'] })", async () => {
    const r = await verifyAndroidToken(
      hooks(await payload({ device: ["MEETS_BASIC_INTEGRITY"] })),
      cfg,
      input,
    );
    expect(r.verdict).toMatchObject({ trusted: true, device: "basic", reasons: [] });
    expect(
      evaluatePolicy(
        r.verdict,
        resolvePolicy(require({ device: ["basic", "standard", "strong"] })),
      ),
    ).toBe("allow");
  });

  it("UNRECOGNIZED_VERSION → app unrecognized, APP_UNRECOGNIZED, still trusted", async () => {
    const r = await verifyAndroidToken(
      hooks(await payload({ app: "UNRECOGNIZED_VERSION" })),
      cfg,
      input,
    );
    expect(r.ok).toBe(true);
    expect(r.verdict).toMatchObject({
      trusted: true,
      app: "unrecognized",
      reasons: ["APP_UNRECOGNIZED"],
    });
  });

  it("requestPackageName mismatch → trusted false, APP_UNRECOGNIZED", async () => {
    const r = await verifyAndroidToken(hooks(await payload({ pkg: "com.evil" })), cfg, input);
    expect(r.ok).toBe(false);
    expect(r.verdict).toMatchObject({ trusted: false, risk: "high" });
    expect(r.verdict.reasons).toContain("APP_UNRECOGNIZED");
    if (!r.ok) expect(r.reason).toBe("APP_UNRECOGNIZED");
  });

  it("no device verdict → none + DEVICE_INTEGRITY_LOW, trusted", async () => {
    const r = await verifyAndroidToken(hooks(await payload({ device: [] })), cfg, input);
    expect(r.verdict).toMatchObject({
      trusted: true,
      device: "none",
      reasons: ["DEVICE_INTEGRITY_LOW"],
    });
  });

  it.each([
    [["UNKNOWN_CONTROLLING"], "high"],
    [["KNOWN_CAPTURING"], "medium"],
    [["KNOWN_INSTALLED"], "low"],
    [undefined, "low"],
  ])("appsDetected %j → risk %s", async (apps, risk) => {
    const r = await verifyAndroidToken(hooks(await payload({ appsDetected: apps })), cfg, input);
    expect(r.verdict).toMatchObject({ trusted: true, risk });
  });

  it("hash mismatch → trusted false, risk high, HASH_MISMATCH", async () => {
    const r = await verifyAndroidToken(hooks(await payload({ hash: "wrong" })), cfg, input);
    expect(r.ok).toBe(false);
    expect(r.verdict).toMatchObject({ trusted: false, risk: "high", reasons: ["HASH_MISMATCH"] });
    if (!r.ok) expect(r.reason).toBe("HASH_MISMATCH");
  });
});

describe("verifyAndroidToken", () => {
  it("reports HASH_MISMATCH when request hash differs", async () => {
    const body = new TextEncoder().encode("{}");
    const hashHex = await computeClientHashHex("POST", "/transfer", "n1", body);
    const correctB64 = encodeClientHashBase64(Uint8Array.from(Buffer.from(hashHex, "hex")));

    const hooks = {
      decodeToken: async () => ({
        requestDetails: { requestHash: "wrong" },
        appIntegrity: {
          appRecognitionVerdict: "PLAY_RECOGNIZED",
          packageName: "com.example.bank",
        },
        deviceIntegrity: {
          deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"],
        },
      }),
    };

    const wrong = await verifyAndroidToken(
      hooks,
      { packageName: "com.example.bank", cloudProjectNumber: "1", maxTokenAgeSec: 60 },
      {
        token: "t",
        method: "POST",
        path: "/transfer",
        nonce: "n1",
        bodyBytes: body,
      },
    );
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) {
      expect(wrong.reason).toBe("HASH_MISMATCH");
    }

    const hooksOk = {
      decodeToken: async () => ({
        requestDetails: {
          timestampMillis: String(Date.now()),
          requestHash: correctB64,
          requestPackageName: "com.example.bank",
        },
        appIntegrity: {
          appRecognitionVerdict: "PLAY_RECOGNIZED",
          packageName: "com.example.bank",
        },
        deviceIntegrity: {
          deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"],
        },
      }),
    };

    const ok = await verifyAndroidToken(
      hooksOk,
      { packageName: "com.example.bank", cloudProjectNumber: "1", maxTokenAgeSec: 60 },
      {
        token: "t",
        method: "POST",
        path: "/transfer",
        nonce: "n1",
        bodyBytes: body,
      },
    );
    expect(ok.ok).toBe(true);
  });

  describe("package name binding", () => {
    const config = { packageName: "com.example.bank", cloudProjectNumber: "1", maxTokenAgeSec: 60 };
    const body = new TextEncoder().encode("{}");

    async function run(overrides: {
      appPackageName?: string;
      requestPackageName?: string;
      appRecognitionVerdict?: string;
    }) {
      const hashHex = await computeClientHashHex("POST", "/transfer", "n1", body);
      const requestHash = encodeClientHashBase64(Uint8Array.from(Buffer.from(hashHex, "hex")));
      const hooks = {
        decodeToken: async () => ({
          requestDetails: {
            timestampMillis: String(Date.now()),
            requestHash,
            requestPackageName: overrides.requestPackageName,
          },
          appIntegrity: {
            appRecognitionVerdict: overrides.appRecognitionVerdict ?? "PLAY_RECOGNIZED",
            packageName: overrides.appPackageName,
          },
          deviceIntegrity: {
            deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"],
          },
        }),
      };
      return verifyAndroidToken(hooks, config, {
        token: "t",
        method: "POST",
        path: "/transfer",
        nonce: "n1",
        bodyBytes: body,
      });
    }

    function expectUnrecognized(r: Awaited<ReturnType<typeof run>>) {
      expect(r.ok).toBe(false);
      expect(r.verdict.reasons).toContain("APP_UNRECOGNIZED");
      expect(r.verdict.trusted).toBe(false);
    }

    it("rejects a token without appIntegrity.packageName", async () => {
      expectUnrecognized(await run({ requestPackageName: "com.example.bank" }));
    });

    it("rejects a token without requestDetails.requestPackageName", async () => {
      expectUnrecognized(await run({ appPackageName: "com.example.bank" }));
    });

    it("denies UNEVALUATED without appIntegrity.packageName, whatever the policy says", async () => {
      const r = await run({
        requestPackageName: "com.example.bank",
        appRecognitionVerdict: "UNEVALUATED",
      });
      expectUnrecognized(r);
      expect(r.verdict.app).toBe("unknown");
      const lenient = require({ app: "genuine" }).onUnverified("step-up").onFail("step-up").build();
      expect(evaluatePolicy(r.verdict, lenient)).toBe("deny");
    });

    it("rejects a token for another requestPackageName", async () => {
      expectUnrecognized(
        await run({
          appPackageName: "com.example.bank",
          requestPackageName: "com.evil.app",
        }),
      );
    });
  });
});

describe("A7 — Android token freshness", () => {
  const cfg = { packageName: "com.example.bank", cloudProjectNumber: "1", maxTokenAgeSec: 60 };
  const body = new TextEncoder().encode("{}");
  const input = { token: "t", method: "POST", path: "/transfer", nonce: "n1", bodyBytes: body };
  const NOW = 1_800_000_000_000;

  async function run(
    ts: unknown,
    over: {
      hash?: string;
      config?: Partial<typeof cfg> & Pick<typeof cfg, "packageName" | "cloudProjectNumber">;
    } = {},
  ) {
    const good = encodeClientHashBase64(await computeClientHash("POST", "/transfer", "n1", body));
    const payload = {
      requestDetails: {
        requestHash: over.hash ?? good,
        requestPackageName: cfg.packageName,
        ...(ts === undefined ? {} : { timestampMillis: ts }),
      },
      appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED", packageName: cfg.packageName },
      deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
    } as unknown as PlayIntegrityPayload;
    return verifyAndroidToken({ decodeToken: async () => payload }, over.config ?? cfg, {
      ...input,
      nowMs: NOW,
    });
  }

  it.each([
    [-60_000, true],
    [-60_001, false],
    [10_000, true],
    [10_001, false],
  ])("token age offset %i ms -> fresh %s", async (offset, fresh) => {
    const r = await run(String(NOW + offset));
    expect(r.ok).toBe(fresh);
    if (!fresh) {
      expect(r.verdict).toMatchObject({ trusted: false, risk: "high" });
      expect(r.verdict.reasons).toContain("TOKEN_EXPIRED");
      if (!r.ok) expect(r.reason).toBe("TOKEN_EXPIRED");
    }
  });

  it("accepts a numeric timestampMillis", async () => {
    expect((await run(NOW - 1000)).ok).toBe(true);
  });

  it.each([[undefined], ["abc"], [""], [null], [{}], [Number.NaN], ["1e3x"]])(
    "missing or non-numeric timestampMillis %j gives TOKEN_EXPIRED",
    async (ts) => {
      const r = await run(ts);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe("TOKEN_EXPIRED");
    },
  );

  it("honours maxTokenAgeSec", async () => {
    const cfg2 = { ...cfg, maxTokenAgeSec: 5 };
    expect((await run(String(NOW - 5000), { config: cfg2 })).ok).toBe(true);
    expect((await run(String(NOW - 5001), { config: cfg2 })).ok).toBe(false);
  });

  it("defaults maxTokenAgeSec to 60 when the config omits it (fail closed)", async () => {
    const { maxTokenAgeSec: _omit, ...noAge } = cfg;
    expect((await run(String(NOW - 60_000), { config: noAge })).ok).toBe(true);
    const r = await run(String(NOW - 61_000), { config: noAge });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("TOKEN_EXPIRED");
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, "60"])(
    "throws TypeError for an invalid maxTokenAgeSec %j",
    async (bad) => {
      await expect(
        run(String(NOW), { config: { ...cfg, maxTokenAgeSec: bad as number } }),
      ).rejects.toThrow(TypeError);
    },
  );

  it("collects reasons in order: HASH_MISMATCH before TOKEN_EXPIRED", async () => {
    const r = await run(String(NOW - 120_000), { hash: "wrong" });
    expect(r.verdict.reasons).toEqual(["HASH_MISMATCH", "TOKEN_EXPIRED"]);
    if (!r.ok) expect(r.reason).toBe("HASH_MISMATCH");
  });

  it("defaults nowMs to Date.now()", async () => {
    const good = encodeClientHashBase64(await computeClientHash("POST", "/transfer", "n1", body));
    const r = await verifyAndroidToken(
      {
        decodeToken: async () => ({
          requestDetails: {
            requestHash: good,
            requestPackageName: cfg.packageName,
            timestampMillis: String(Date.now()),
          },
          appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED", packageName: cfg.packageName },
          deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
        }),
      },
      cfg,
      input,
    );
    expect(r.ok).toBe(true);
  });
});

describe("A8 — verifyAndroidToken dependency errors (R8)", () => {
  const cfg = { packageName: "p", cloudProjectNumber: "1", maxTokenAgeSec: 60 };
  const input = { token: "t", method: "POST", path: "/x", nonce: "n", bodyBytes: new Uint8Array() };

  it("rethrows AttestDependencyError from decodeToken", async () => {
    const dep = new AttestDependencyError("down");
    await expect(
      verifyAndroidToken({ decodeToken: () => Promise.reject(dep) }, cfg, input),
    ).rejects.toBe(dep);
  });

  it("still maps a plain decode error to SIGNATURE_INVALID", async () => {
    const r = await verifyAndroidToken(
      { decodeToken: () => Promise.reject(new Error("bad")) },
      cfg,
      input,
    );
    expect(r).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
  });

  it("a branded foreign dependency error from decodeToken is rethrown, not SIGNATURE_INVALID", async () => {
    const foreign = new Error("down");
    Object.defineProperty(foreign, Symbol.for("attest-toolkit.AttestDependencyError"), {
      value: true,
    });
    await expect(
      verifyAndroidToken({ decodeToken: () => Promise.reject(foreign) }, cfg, input),
    ).rejects.toBe(foreign);
  });

  it.each([null, 42, "x", []])("decodeToken resolving %j gives SIGNATURE_INVALID", async (v) => {
    const r = await verifyAndroidToken(
      { decodeToken: () => Promise.resolve(v as unknown as PlayIntegrityPayload) },
      cfg,
      input,
    );
    expect(r).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
  });
});

describe("createPlayIntegrityDecodeHooks", () => {
  it("wraps the decode callback as decodeToken", async () => {
    const payload: PlayIntegrityPayload = {};
    const decode = async () => payload;
    const hooks = createPlayIntegrityDecodeHooks(decode);
    expect(hooks.decodeToken).toBe(decode);
    expect(await hooks.decodeToken("t")).toBe(payload);
  });
});
