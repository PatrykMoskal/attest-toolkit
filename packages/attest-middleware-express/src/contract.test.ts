import {
  AttestDependencyError,
  computeClientHash,
  encodeClientHashBase64,
  require,
  type AttestServerConfig,
  type PolicyInput,
  type ReasonCode,
  type Verdict,
} from "@attest-toolkit/core";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attest, createAttestRouter } from "./middleware.js";
import type { AttestMiddlewareDeps } from "./types.js";

// K1 contract: every non-2xx attest response is exactly { error, reasons }.

beforeEach(() => vi.stubEnv("ATTEST_ALLOW_MOCK", "1"));
afterEach(() => vi.unstubAllEnvs());

const mockConfig: AttestServerConfig = {
  mode: "mock",
  nonceTtlSec: 300,
  apple: { appIds: ["TEAM.com.example"] },
};
const realConfig: AttestServerConfig = {
  mode: "real",
  nonceTtlSec: 300,
  apple: { appIds: ["TEAM.com.example"], allowDevelopmentEnvironment: true },
};

const goodVerdict: Verdict = {
  trusted: true,
  platform: "ios",
  app: "genuine",
  device: "strong",
  risk: "low",
  reasons: [],
  raw: { secret: "platform payload" },
};
const untrustedSoft: Verdict = {
  ...goodVerdict,
  trusted: false,
  device: "basic",
  reasons: ["DEVICE_INTEGRITY_LOW"],
};

// Trusted proof, weaker app: only a requirement miss reaches onFail.
const unrecognizedApp: Verdict = {
  ...goodVerdict,
  app: "unrecognized",
  reasons: ["APP_UNRECOGNIZED"],
};

const attestBody = { keyId: "kid", attestation: "dGVzdA==", nonce: "n-1" };
const denyPolicy = require({ app: "genuine" }).onUnverified("deny").onFail("deny");
const stepUpPolicy = require({ app: "genuine" }).onUnverified("deny").onFail("step-up");

type Built = { app: express.Express; handler: ReturnType<typeof vi.fn>; store: MemoryAttestStore };

function build(
  options: {
    config?: AttestServerConfig;
    policy?: PolicyInput;
    deps?: Partial<AttestMiddlewareDeps> & Record<string, unknown>;
    before?: express.RequestHandler;
    bodyLimitBytes?: number;
  } = {},
): Built {
  const store = new MemoryAttestStore();
  const deps = { store, config: options.config ?? mockConfig, ...options.deps };
  const handler = vi.fn((_req: express.Request, res: express.Response) => {
    res.json({ ok: true });
  });
  const app = express();
  if (options.before) app.use(options.before);
  app.use(createAttestRouter(deps));
  app.post(
    "/transfer",
    ...attest(deps, {
      policy: options.policy ?? denyPolicy,
      bodyLimitBytes: options.bodyLimitBytes,
    }),
    handler,
  );
  return { app, handler, store };
}

async function protectedMock(b: Built, verdict: Verdict, body = "{}") {
  await b.store.putNonce("n-1", 300, "assert");
  return request(b.app)
    .post("/transfer")
    .set("Content-Type", "application/json")
    .set("X-Attest-Platform", "ios")
    .set("X-Attest-Nonce", "n-1")
    .set("X-Attest-Mock-Verdict", JSON.stringify(verdict))
    .send(body);
}

async function protectedKeyUnknown(policy: PolicyInput) {
  const b = build({
    config: realConfig,
    policy,
    deps: { appleHooks: { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() } },
  });
  await b.store.putNonce("n-1", 300, "assert");
  const res = await request(b.app)
    .post("/transfer")
    .set("X-Attest-Platform", "ios")
    .set("X-Attest-Nonce", "n-1")
    .set("X-Attest-Key-Id", "no-such-key")
    .set("X-Attest-Assertion", "dGVzdA==")
    .send("{}");
  return { b, res };
}

const throwingStore = () => {
  const store = new MemoryAttestStore();
  store.putNonce = () => Promise.reject(new Error("redis down"));
  store.consumeNonce = () => Promise.reject(new Error("redis down"));
  return store;
};

type Row = {
  name: string;
  run: () => Promise<{ res: request.Response; b?: Built }>;
  status: number;
  error: string;
  reasons: ReasonCode[];
};

const rows: Row[] = [
  {
    name: "protected Content-Encoding gzip",
    run: async () => {
      const b = build();
      const res = await request(b.app)
        .post("/transfer")
        .set("X-Attest-Platform", "ios")
        .set("Content-Encoding", "gzip")
        .send("{}");
      return { b, res };
    },
    status: 415,
    error: "unsupported_media_type",
    reasons: [],
  },
  {
    name: "unverified without a captured body → onUnverified",
    run: async () => {
      const b = build({ before: express.json() });
      return { b, res: await request(b.app).post("/transfer").send({ amount: 1 }) };
    },
    status: 403,
    error: "attest_denied",
    reasons: ["UNSUPPORTED_DEVICE"],
  },
  {
    name: "challenge rate-limited",
    run: async () => {
      const b = build({ deps: { rateLimit: { hit: async () => false } } });
      return { res: await request(b.app).get("/attest/challenge") };
    },
    status: 429,
    error: "rate_limited",
    reasons: [],
  },
  {
    name: "challenge store throws",
    run: async () => {
      const b = build({ deps: { store: throwingStore() } });
      return { res: await request(b.app).get("/attest/challenge") };
    },
    status: 503,
    error: "attest_unavailable",
    reasons: [],
  },
  {
    name: "POST /attest without appleHooks",
    run: async () => ({
      res: await request(build().app).post("/attest").send(attestBody),
    }),
    status: 501,
    error: "verifier_not_configured",
    reasons: [],
  },
  {
    name: "POST /attest invalid JSON",
    run: async () => ({
      res: await request(
        build({ deps: { appleHooks: { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() } } })
          .app,
      )
        .post("/attest")
        .set("Content-Type", "application/json")
        .send("{"),
    }),
    status: 400,
    error: "invalid_request",
    reasons: [],
  },
  ...(
    [
      ["Content-Encoding", "bogus", 415, "unsupported_media_type"],
      ["Content-Encoding", "gzip", 400, "invalid_request"],
      ["Content-Type", "application/json; charset=foo", 415, "unsupported_media_type"],
    ] as const
  ).map(([header, value, status, error]) => ({
    name: `POST /attest ${header}: ${value} that the parser rejects`,
    run: async () => ({
      res: await request(
        build({ deps: { appleHooks: { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() } } })
          .app,
      )
        .post("/attest")
        .set("Content-Type", "application/json")
        .set(header, value)
        .send("{}"),
    }),
    status,
    error,
    reasons: [],
  })),
  {
    name: "POST /attest schema failure",
    run: async () => ({
      res: await request(
        build({ deps: { appleHooks: { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() } } })
          .app,
      )
        .post("/attest")
        .send({ keyId: 1 }),
    }),
    status: 400,
    error: "invalid_request",
    reasons: [],
  },
  {
    name: "POST /attest JSON over 64 kb",
    run: async () => ({
      res: await request(
        build({ deps: { appleHooks: { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() } } })
          .app,
      )
        .post("/attest")
        .set("Content-Type", "application/json")
        .send(JSON.stringify({ ...attestBody, nonce: "y".repeat(70_000) })),
    }),
    status: 413,
    error: "payload_too_large",
    reasons: [],
  },
  {
    name: "POST /attest unknown nonce",
    run: async () => ({
      res: await request(
        build({ deps: { appleHooks: { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() } } })
          .app,
      )
        .post("/attest")
        .send(attestBody),
    }),
    status: 403,
    error: "attest_denied",
    reasons: ["NONCE_UNKNOWN"],
  },
  {
    name: "POST /attest Apple verification fails",
    run: async () => {
      const b = build({
        deps: {
          appleHooks: {
            verifyAttestation: vi.fn().mockRejectedValue(new Error("bad cbor")),
            verifyAssertion: vi.fn(),
          },
        },
      });
      await b.store.putNonce("n-1", 300, "attest");
      return { res: await request(b.app).post("/attest").send(attestBody) };
    },
    status: 403,
    error: "attest_denied",
    reasons: ["SIGNATURE_INVALID"],
  },
  {
    name: "POST /attest for an existing keyId",
    run: async () => {
      const b = build({
        deps: {
          appleHooks: {
            verifyAttestation: vi
              .fn()
              .mockResolvedValue({ publicKey: "pk", environment: "production" }),
            verifyAssertion: vi.fn(),
          },
        },
      });
      await b.store.saveKey(attestBody.keyId, {
        publicKey: "old",
        counter: 0,
        environment: "production",
        createdAt: 0,
      });
      await b.store.putNonce("n-1", 300, "attest");
      return { res: await request(b.app).post("/attest").send(attestBody) };
    },
    status: 409,
    error: "key_exists",
    reasons: [],
  },
  {
    name: "protected deny",
    run: async () => {
      const b = build();
      return { b, res: await protectedMock(b, untrustedSoft) };
    },
    status: 403,
    error: "attest_denied",
    reasons: ["DEVICE_INTEGRITY_LOW"],
  },
  {
    name: "protected step-up",
    run: async () => {
      const b = build({ policy: stepUpPolicy });
      return { b, res: await protectedMock(b, unrecognizedApp) };
    },
    status: 428,
    error: "attest_step_up",
    reasons: ["APP_UNRECOGNIZED"],
  },
  {
    name: "protected KEY_UNKNOWN",
    run: () => protectedKeyUnknown(denyPolicy),
    status: 401,
    error: "attest_key_unknown",
    reasons: ["KEY_UNKNOWN"],
  },
  {
    name: "protected body over limit",
    run: async () => {
      const b = build({ bodyLimitBytes: 10 });
      return {
        b,
        res: await protectedMock(b, goodVerdict, JSON.stringify({ a: "x".repeat(100) })),
      };
    },
    status: 413,
    error: "payload_too_large",
    reasons: [],
  },
  {
    name: "protected body consumed upstream",
    run: async () => {
      const b = build({ before: express.json() });
      return { b, res: await protectedMock(b, goodVerdict, JSON.stringify({ a: 1 })) };
    },
    status: 403,
    error: "attest_denied",
    reasons: ["HASH_MISMATCH"],
  },
  {
    name: "protected store throws",
    run: async () => {
      const b = build({ deps: { store: throwingStore() } });
      const res = await request(b.app)
        .post("/transfer")
        .set("X-Attest-Platform", "ios")
        .set("X-Attest-Nonce", "n-1")
        .set("X-Attest-Mock-Verdict", JSON.stringify(goodVerdict))
        .send("{}");
      return { b, res };
    },
    status: 503,
    error: "attest_unavailable",
    reasons: [],
  },
];

describe("S12 — error envelope contract (K1)", () => {
  it.each(rows.map((r) => [r.name, r] as const))("%s", async (_name, row) => {
    const { res, b } = await row.run();
    expect(res.status).toBe(row.status);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body).toEqual({ error: row.error, reasons: row.reasons });
    if (b) expect(b.handler).not.toHaveBeenCalled();
  });

  it("challenge sets Cache-Control: no-store", async () => {
    const res = await request(build().app).get("/attest/challenge");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("KEY_UNKNOWN gives 401 even with onFail('step-up')", async () => {
    const { res, b } = await protectedKeyUnknown(stepUpPolicy);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "attest_key_unknown", reasons: ["KEY_UNKNOWN"] });
    expect(b.handler).not.toHaveBeenCalled();
  });

  it("debug: true adds the verdict to deny bodies", async () => {
    const b = build({ config: { ...mockConfig, debug: true } });
    const res = await protectedMock(b, untrustedSoft);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("attest_denied");
    expect(res.body.verdict.reasons).toEqual(["DEVICE_INTEGRITY_LOW"]);
  });

  it("allow still reaches the handler", async () => {
    const b = build();
    const res = await protectedMock(b, goodVerdict);
    expect(res.status).toBe(200);
    expect(b.handler).toHaveBeenCalledTimes(1);
  });

  describe("Android real-mode contract", () => {
    const realAndroidConfig: AttestServerConfig = {
      mode: "real",
      nonceTtlSec: 300,
      google: { packageName: "com.example", cloudProjectNumber: "1" },
    };
    const lenient = require({ app: "genuine" }).onUnverified("deny").onFail("allow").build();

    function androidApp(
      decodeToken: () => Promise<unknown>,
      policy: Parameters<typeof attest>[1]["policy"] = lenient,
    ) {
      const deps = {
        store: new MemoryAttestStore(),
        config: realAndroidConfig,
        googleHooks: { decodeToken } as unknown as AttestMiddlewareDeps["googleHooks"],
      };
      const handler = vi.fn((_req: express.Request, res: express.Response) => {
        res.json({ ok: true });
      });
      const app = express();
      app.use(createAttestRouter(deps));
      app.post("/transfer", ...attest(deps, { policy }), handler);
      return { app, handler };
    }

    it("an expired Android token is denied even with onFail('allow')", async () => {
      const body = "{}";
      let nonce = "";
      // Valid for this request in every respect except its age.
      const decodeToken = async () => ({
        requestDetails: {
          timestampMillis: String(Date.now() - 10 * 60_000),
          requestHash: encodeClientHashBase64(
            await computeClientHash("POST", "/transfer", nonce, new TextEncoder().encode(body)),
          ),
          requestPackageName: "com.example",
        },
        appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED", packageName: "com.example" },
        deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
      });
      const { app, handler } = androidApp(decodeToken);
      nonce = (await request(app).get("/attest/challenge")).body.nonce as string;
      const res = await request(app)
        .post("/transfer")
        .set("X-Attest-Platform", "android")
        .set("X-Attest-Nonce", nonce)
        .set("X-Attest-Token", "a.b.c.d.e")
        .set("Content-Type", "text/plain")
        .send(body);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "attest_denied", reasons: ["TOKEN_EXPIRED"] });
      expect(handler).not.toHaveBeenCalled();
    });

    // A token that is valid for this request, with the given integrity fields.
    function validToken(over: { packageName?: string; deviceVerdicts?: string[] }) {
      let nonce = "";
      const decode = async () => ({
        requestDetails: {
          timestampMillis: String(Date.now()),
          requestHash: encodeClientHashBase64(
            await computeClientHash("POST", "/transfer", nonce, new TextEncoder().encode("{}")),
          ),
          requestPackageName: "com.example",
        },
        appIntegrity: {
          appRecognitionVerdict: "PLAY_RECOGNIZED",
          packageName: over.packageName ?? "com.example",
        },
        deviceIntegrity: over.deviceVerdicts
          ? { deviceRecognitionVerdict: over.deviceVerdicts }
          : {},
      });
      return { decode, setNonce: (n: string) => (nonce = n) };
    }

    it("an Android package mismatch is denied even with onFail('allow')", async () => {
      const t = validToken({
        packageName: "com.other",
        deviceVerdicts: ["MEETS_DEVICE_INTEGRITY"],
      });
      const { app, handler } = androidApp(t.decode);
      const nonce = (await request(app).get("/attest/challenge")).body.nonce as string;
      t.setNonce(nonce);
      const res = await request(app)
        .post("/transfer")
        .set("X-Attest-Platform", "android")
        .set("X-Attest-Nonce", nonce)
        .set("X-Attest-Token", "a.b.c.d.e")
        .set("Content-Type", "text/plain")
        .send("{}");
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "attest_denied", reasons: ["APP_UNRECOGNIZED"] });
      expect(handler).not.toHaveBeenCalled();
    });

    it("an Android weak device steps up under onFail('step-up') with a device requirement", async () => {
      const t = validToken({});
      const policy = require({ device: ["strong", "standard"] })
        .onUnverified("deny")
        .onFail("step-up");
      const { app, handler } = androidApp(t.decode, policy);
      const nonce = (await request(app).get("/attest/challenge")).body.nonce as string;
      t.setNonce(nonce);
      const res = await request(app)
        .post("/transfer")
        .set("X-Attest-Platform", "android")
        .set("X-Attest-Nonce", nonce)
        .set("X-Attest-Token", "a.b.c.d.e")
        .set("Content-Type", "text/plain")
        .send("{}");
      expect(res.status).toBe(428);
      expect(res.body.error).toBe("attest_step_up");
      expect(handler).not.toHaveBeenCalled();
    });

    it("an Android decode dependency failure gives 503 attest_unavailable", async () => {
      const { app, handler } = androidApp(() =>
        Promise.reject(new AttestDependencyError("Play Integrity is down")),
      );
      const nonce = (await request(app).get("/attest/challenge")).body.nonce as string;
      const res = await request(app)
        .post("/transfer")
        .set("X-Attest-Platform", "android")
        .set("X-Attest-Nonce", nonce)
        .set("X-Attest-Token", "a.b.c.d.e")
        .set("Content-Type", "text/plain")
        .send("{}");
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
      expect(handler).not.toHaveBeenCalled();
    });
  });
});
