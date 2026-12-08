import {
  computeClientHash,
  computeClientHashHex,
  encodeClientHashBase64,
  evaluatePolicy,
  require,
  resolvePolicy,
} from "attest-core";
import { describe, expect, it } from "vitest";
import { verifyAndroidToken, type PlayIntegrityPayload } from "./verifier.js";

describe("A6 — Android mapping (K4, K5)", () => {
  const cfg = { packageName: "com.example.bank", cloudProjectNumber: "1" };
  const body = new TextEncoder().encode("{}");
  const input = { token: "t", method: "POST", path: "/transfer", nonce: "n1", bodyBytes: body };

  async function payload(
    o: { device?: string[]; app?: string; pkg?: string; hash?: string; appsDetected?: string[] } = {},
  ): Promise<PlayIntegrityPayload> {
    const good = encodeClientHashBase64(await computeClientHash("POST", "/transfer", "n1", body));
    return {
      requestDetails: { requestHash: o.hash ?? good, requestPackageName: o.pkg ?? cfg.packageName },
      appIntegrity: { appRecognitionVerdict: o.app ?? "PLAY_RECOGNIZED", packageName: cfg.packageName },
      deviceIntegrity: { deviceRecognitionVerdict: o.device ?? ["MEETS_DEVICE_INTEGRITY"] },
      ...(o.appsDetected
        ? { environmentDetails: { appAccessRiskVerdict: { appsDetected: o.appsDetected } } }
        : {}),
    };
  }
  const hooks = (p: PlayIntegrityPayload) => ({ decodeToken: async () => p });

  it("a basic device is trusted and passes require({ device: ['basic','standard','strong'] })", async () => {
    const r = await verifyAndroidToken(hooks(await payload({ device: ["MEETS_BASIC_INTEGRITY"] })), cfg, input);
    expect(r.verdict).toMatchObject({ trusted: true, device: "basic", reasons: [] });
    expect(
      evaluatePolicy(r.verdict, resolvePolicy(require({ device: ["basic", "standard", "strong"] }))),
    ).toBe("allow");
  });

  it("UNRECOGNIZED_VERSION → app unrecognized, APP_UNRECOGNIZED, still trusted", async () => {
    const r = await verifyAndroidToken(hooks(await payload({ app: "UNRECOGNIZED_VERSION" })), cfg, input);
    expect(r.ok).toBe(true);
    expect(r.verdict).toMatchObject({ trusted: true, app: "unrecognized", reasons: ["APP_UNRECOGNIZED"] });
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
    expect(r.verdict).toMatchObject({ trusted: true, device: "none", reasons: ["DEVICE_INTEGRITY_LOW"] });
  });

  it.each([
    [["UNKNOWN_CONTROLLING"], "high"],
    [["KNOWN_CAPTURING"], "medium"],
    [["KNOWN_INSTALLED"], "low"],
    [undefined, "low"],
  ])("appsDetected %j → risk %s", async (apps, risk) => {
    const r = await verifyAndroidToken(
      hooks(await payload({ appsDetected: apps as string[] | undefined })),
      cfg,
      input,
    );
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
    const hashHex = await computeClientHashHex(
      "POST",
      "/transfer",
      "n1",
      body,
    );
    const correctB64 = encodeClientHashBase64(
      Uint8Array.from(Buffer.from(hashHex, "hex")),
    );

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
      { packageName: "com.example.bank", cloudProjectNumber: "1" },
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
      { packageName: "com.example.bank", cloudProjectNumber: "1" },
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
    const config = { packageName: "com.example.bank", cloudProjectNumber: "1" };
    const body = new TextEncoder().encode("{}");

    async function run(overrides: {
      appPackageName?: string;
      requestPackageName?: string;
    }) {
      const hashHex = await computeClientHashHex("POST", "/transfer", "n1", body);
      const requestHash = encodeClientHashBase64(
        Uint8Array.from(Buffer.from(hashHex, "hex")),
      );
      const hooks = {
        decodeToken: async () => ({
          requestDetails: {
            requestHash,
            requestPackageName: overrides.requestPackageName,
          },
          appIntegrity: {
            appRecognitionVerdict: "PLAY_RECOGNIZED",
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
      expectUnrecognized(
        await run({ requestPackageName: "com.example.bank" }),
      );
    });

    it("rejects a token without requestDetails.requestPackageName", async () => {
      expectUnrecognized(await run({ appPackageName: "com.example.bank" }));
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
