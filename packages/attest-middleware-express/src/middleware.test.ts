import {
  require,
  type AttestKeyRecord,
  type AttestStore,
  type ConsumeNonceResult,
  type Verdict,
} from "attest-core";
import { MemoryAttestStore } from "attest-store-memory";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attest,
  attestMiddleware,
  createAttestRouter,
  rawBodyCapture,
} from "./middleware.js";

const mockVerdict: Verdict = {
  trusted: true,
  platform: "ios",
  app: "genuine",
  device: "strong",
  risk: "low",
  reasons: [],
  raw: {},
};

const stubAppleHooks = {
  verifyAttestation: vi.fn(),
  verifyAssertion: vi.fn(),
};

const iosAttestBody = {
  keyId: "kid",
  attestation: "dGVzdA==",
  nonce: "test-nonce",
};

function attestRouterApp(store: MemoryAttestStore) {
  const app = express();
  app.use(express.json());
  app.use(
    createAttestRouter({
      store,
      config: {
        mode: "mock",
        nonceTtlSec: 300,
        apple: { appIds: ["TEAM.com.example"] },
      },
      appleHooks: stubAppleHooks,
    }),
  );
  return app;
}

beforeEach(() => {
  vi.stubEnv("ATTEST_ALLOW_MOCK", "1");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("attest middleware", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns NONCE_REUSED on POST /attest when nonce was consumed", async () => {
    const store = new MemoryAttestStore();
    const nonce = "nonce-reused";
    await store.putNonce(nonce, 300, "attest");
    await store.consumeNonce(nonce, "attest");
    const app = attestRouterApp(store);
    const res = await request(app)
      .post("/attest")
      .send({ ...iosAttestBody, nonce });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["NONCE_REUSED"] });
  });

  it("returns NONCE_EXPIRED on POST /attest when nonce expired", async () => {
    vi.useFakeTimers();
    const store = new MemoryAttestStore();
    const nonce = "nonce-expired";
    await store.putNonce(nonce, 300, "attest");
    vi.advanceTimersByTime(301_000);
    const app = attestRouterApp(store);
    const res = await request(app)
      .post("/attest")
      .send({ ...iosAttestBody, nonce });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["NONCE_EXPIRED"] });
  });

  it("issues challenge nonce", async () => {
    const store = new MemoryAttestStore();
    const app = express();
    app.use(
      createAttestRouter({
        store,
        config: {
          mode: "mock",
          nonceTtlSec: 300,
          apple: { appIds: ["TEAM.com.example"] },
        },
      }),
    );
    const res = await request(app).get("/attest/challenge");
    expect(res.status).toBe(200);
    expect(res.body.nonce).toBeTruthy();
  });

  it("allows transfer in mock mode", async () => {
    const store = new MemoryAttestStore();
    const deps = {
      store,
      config: {
        mode: "mock" as const,
        nonceTtlSec: 300,
        apple: { appIds: ["TEAM.com.example"] },
      },
    };
    const app = express();
    app.use(createAttestRouter(deps));
    app.post(
      "/transfer",
      ...attest(deps, {
        policy: require({ app: "genuine" })
          .onUnverified("deny")
          .onFail("deny")
          .build(),
      }),
      (req, res) => res.json({ ok: true }),
    );

    const challenge = await request(app).get("/attest/challenge");
    const res = await request(app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", challenge.body.nonce)
      .set("X-Attest-Mock-Verdict", JSON.stringify(mockVerdict))
      .send('{"amount":1}');
    expect(res.status).toBe(200);
  });

  it("denies when raw body was not captured", async () => {
    const store = new MemoryAttestStore();
    const deps = {
      store,
      config: {
        mode: "mock" as const,
        nonceTtlSec: 300,
        apple: { appIds: ["TEAM.com.example"] },
      },
    };
    const app = express();
    app.use(express.json());
    app.use(createAttestRouter(deps));
    let handlerHit = false;
    app.post(
      "/transfer",
      attestMiddleware(deps, {
        policy: require({ app: "genuine" })
          .onUnverified("deny")
          .onFail("deny")
          .build(),
      }),
      (_req, res) => {
        handlerHit = true;
        res.json({ ok: true });
      },
    );

    const challenge = await request(app).get("/attest/challenge");
    const res = await request(app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", challenge.body.nonce)
      .send({ amount: 1 });
    expect(handlerHit).toBe(false);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["HASH_MISMATCH"] });
  });

  it("rejects invalid mock verdict header", async () => {
    const store = new MemoryAttestStore();
    const deps = {
      store,
      config: {
        mode: "mock" as const,
        nonceTtlSec: 300,
        apple: { appIds: ["TEAM.com.example"] },
      },
    };
    const app = express();
    app.use(createAttestRouter(deps));
    app.post(
      "/transfer",
      ...attest(deps, {
        policy: require({ app: "genuine" })
          .onUnverified("deny")
          .onFail("deny")
          .build(),
      }),
      (_req, res) => res.json({ ok: true }),
    );

    const challenge = await request(app).get("/attest/challenge");
    const res = await request(app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", challenge.body.nonce)
      .set("X-Attest-Mock-Verdict", "not-json")
      .send("{}");
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["SIGNATURE_INVALID"] });
  });

  it("rejects reused nonce", async () => {
    const store = new MemoryAttestStore();
    const deps = {
      store,
      config: {
        mode: "mock" as const,
        nonceTtlSec: 300,
        apple: { appIds: ["TEAM.com.example"] },
      },
    };
    const app = express();
    app.use(createAttestRouter(deps));
    app.post(
      "/transfer",
      ...attest(deps, {
        policy: require({ app: "genuine" })
          .onUnverified("deny")
          .onFail("deny")
          .build(),
      }),
      (_req, res) => res.json({ ok: true }),
    );

    const challenge = await request(app).get("/attest/challenge");
    const nonce = challenge.body.nonce;
    const headers = {
      "X-Attest-Platform": "ios",
      "X-Attest-Nonce": nonce,
      "X-Attest-Mock-Verdict": JSON.stringify(mockVerdict),
    };
    await request(app).post("/transfer").set(headers).send("{}");
    const replay = await request(app).post("/transfer").set(headers).send("{}");
    expect(replay.status).toBe(403);
    expect(replay.body.reasons).toContain("NONCE_REUSED");
  });

  describe("body handling", () => {
    const mockDeps = (store: MemoryAttestStore) => ({
      store,
      config: {
        mode: "mock" as const,
        nonceTtlSec: 300,
        apple: { appIds: ["TEAM.com.example"] },
      },
    });
    const policy = require({ app: "genuine" })
      .onUnverified("deny")
      .onFail("deny")
      .build();

    async function postAttest(app: express.Express, store: MemoryAttestStore) {
      await store.putNonce("n1", 300, "attest");
      stubAppleHooks.verifyAttestation.mockResolvedValue({
        publicKey: "pk",
        environment: "production",
      });
      return request(app)
        .post("/attest")
        .send({ keyId: "kid", attestation: "dGVzdA==", nonce: "n1" });
    }

    it("POST /attest works without an app-level JSON parser", async () => {
      const store = new MemoryAttestStore();
      const app = express();
      app.use(createAttestRouter({ ...mockDeps(store), appleHooks: stubAppleHooks }));
      const res = await postAttest(app, store);
      expect(res.status).toBe(204);
      expect(await store.getKey("kid")).not.toBeNull();
    });

    it("POST /attest works behind a global express.json()", async () => {
      const store = new MemoryAttestStore();
      const app = attestRouterApp(store);
      const res = await postAttest(app, store);
      expect(res.status).toBe(204);
      expect(await store.getKey("kid")).not.toBeNull();
    });

    it("protected route behind global express.json() denies instead of hanging", async () => {
      const store = new MemoryAttestStore();
      const deps = mockDeps(store);
      const app = express();
      app.use(express.json());
      app.use(createAttestRouter(deps));
      app.post("/transfer", ...attest(deps, { policy }), (_req, res) =>
        res.json({ ok: true }),
      );
      const challenge = await request(app).get("/attest/challenge");
      const res = await request(app)
        .post("/transfer")
        .timeout(2000)
        .set("X-Attest-Platform", "ios")
        .set("X-Attest-Nonce", challenge.body.nonce)
        .set("X-Attest-Mock-Verdict", JSON.stringify(mockVerdict))
        .send({ amount: 1 });
      expect(res.status).toBe(403);
      expect(res.body.reasons).toContain("HASH_MISMATCH");
    });

    it("returns 413 when the body exceeds bodyLimitBytes", async () => {
      const store = new MemoryAttestStore();
      const deps = mockDeps(store);
      const handler = vi.fn((_req: unknown, res: express.Response) =>
        res.json({ ok: true }),
      );
      const app = express();
      app.post(
        "/transfer",
        ...attest(deps, { policy, bodyLimitBytes: 16 }),
        handler,
      );
      const res = await request(app)
        .post("/transfer")
        .timeout(2000)
        .set("X-Attest-Platform", "ios")
        .set("Content-Type", "text/plain")
        .send("x".repeat(64));
      expect(res.status).toBe(413);
      expect(res.body.error).toBe("payload_too_large");
      expect(handler).not.toHaveBeenCalled();
    });

    it("handles a bodyless GET protected route", async () => {
      const store = new MemoryAttestStore();
      const deps = mockDeps(store);
      const app = express();
      app.use(createAttestRouter(deps));
      app.get("/balance", ...attest(deps, { policy }), (_req, res) =>
        res.json({ ok: true }),
      );
      const challenge = await request(app).get("/attest/challenge");
      const res = await request(app)
        .get("/balance")
        .timeout(2000)
        .set("X-Attest-Platform", "ios")
        .set("X-Attest-Nonce", challenge.body.nonce)
        .set("X-Attest-Mock-Verdict", JSON.stringify(mockVerdict));
      expect(res.status).toBe(200);
    });
  });

  describe("no usable proof never does better than no header", () => {
    // Only an Android verifier: real mode can start, iOS has no verifier.
    const realDeps = (store: MemoryAttestStore) => ({
      store,
      config: {
        mode: "real" as const,
        nonceTtlSec: 300,
        google: { packageName: "com.example", cloudProjectNumber: "1" },
      },
      googleHooks: { decodeToken: vi.fn() },
    });
    const lenientPolicy = require({ app: "genuine" })
      .onUnverified("deny")
      .onFail("allow")
      .build();

    async function postWithPlatform(platform: string) {
      const store = new MemoryAttestStore();
      const deps = realDeps(store);
      const handler = vi.fn((_req: unknown, res: express.Response) =>
        res.json({ ok: true }),
      );
      const app = express();
      app.use(createAttestRouter(deps));
      app.post("/transfer", ...attest(deps, { policy: lenientPolicy }), handler);
      const challenge = await request(app).get("/attest/challenge");
      const res = await request(app)
        .post("/transfer")
        .timeout(2000)
        .set("X-Attest-Platform", platform)
        .set("X-Attest-Nonce", challenge.body.nonce)
        .set("Content-Type", "text/plain")
        .send("{}");
      return { res, handler };
    }

    it("denies an unknown platform with a fresh nonce", async () => {
      const { res, handler } = await postWithPlatform("web");
      expect(res.status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
    });

    it("denies ios when no appleHooks are configured", async () => {
      const { res, handler } = await postWithPlatform("ios");
      expect(res.status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
    });

    it("denies a hard reason even under onFail(allow)", async () => {
      const store = new MemoryAttestStore();
      const deps = realDeps(store);
      const handler = vi.fn((_req: unknown, res: express.Response) =>
        res.json({ ok: true }),
      );
      const app = express();
      app.use(express.json());
      app.use(createAttestRouter(deps));
      app.post("/transfer", ...attest(deps, { policy: lenientPolicy }), handler);
      const challenge = await request(app).get("/attest/challenge");
      const res = await request(app)
        .post("/transfer")
        .timeout(2000)
        .set("X-Attest-Platform", "ios")
        .set("X-Attest-Nonce", challenge.body.nonce)
        .send({ amount: 1 });
      expect(res.status).toBe(403);
      expect(res.body.reasons).toContain("HASH_MISMATCH");
      expect(handler).not.toHaveBeenCalled();
    });
  });

  it("rawBodyCapture rejects an invalid limitBytes at construction", () => {
    expect(() => rawBodyCapture({ limitBytes: Number.NaN })).toThrow(TypeError);
    expect(() => rawBodyCapture({ limitBytes: -1 })).toThrow(TypeError);
  });

  describe("S7 — store failures return 503 without crashing", () => {
    const baseConfig = {
      mode: "mock" as const,
      nonceTtlSec: 300,
      apple: { appIds: ["TEAM.com.example"] },
    };

    class ThrowingStore implements AttestStore {
      constructor(private readonly failOn: keyof AttestStore) {}

      async putNonce(): Promise<void> {
        if (this.failOn === "putNonce") throw new Error("putNonce failed");
      }

      async consumeNonce(_nonce: string): Promise<ConsumeNonceResult> {
        if (this.failOn === "consumeNonce") {
          throw new Error("consumeNonce failed");
        }
        return "ok";
      }

      async saveKey(): Promise<boolean> {
        if (this.failOn === "saveKey") throw new Error("saveKey failed");
        return true;
      }

      async getKey(): Promise<AttestKeyRecord | null> {
        if (this.failOn === "getKey") throw new Error("getKey failed");
        return { publicKey: "pk", counter: 0, environment: "production", createdAt: 0 };
      }

      async advanceCounter(): Promise<boolean> {
        if (this.failOn === "advanceCounter") {
          throw new Error("advanceCounter failed");
        }
        return true;
      }
    }

    it("GET /attest/challenge returns 503 when putNonce throws", async () => {
      const onError = vi.fn();
      const store = new ThrowingStore("putNonce");
      const app = express();
      app.use(
        createAttestRouter({
          store,
          config: baseConfig,
          onError,
        }),
      );
      const res = await request(app).get("/attest/challenge");
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[1]).toEqual({ stage: "challenge", cause: "dependency_failed" });
    });

    it("POST /attest returns 503 when consumeNonce throws", async () => {
      const onError = vi.fn();
      const store = new ThrowingStore("consumeNonce");
      const app = express();
      app.use(
        createAttestRouter({
          store,
          config: baseConfig,
          appleHooks: stubAppleHooks,
          onError,
        }),
      );
      const res = await request(app)
        .post("/attest")
        .send(iosAttestBody);
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[1]).toEqual({ stage: "register", cause: "dependency_failed" });
    });

    it("POST /attest keeps body-parser 400 for invalid JSON", async () => {
      const store = new MemoryAttestStore();
      const app = express();
      app.use(
        createAttestRouter({
          store,
          config: baseConfig,
          appleHooks: stubAppleHooks,
        }),
      );
      const res = await request(app)
        .post("/attest")
        .set("Content-Type", "application/json")
        .send("{");
      expect(res.status).toBe(400);
    });

    it("POST /attest keeps body-parser 413 when JSON exceeds limit", async () => {
      const store = new MemoryAttestStore();
      const app = express();
      app.use(
        createAttestRouter({
          store,
          config: baseConfig,
          appleHooks: stubAppleHooks,
        }),
      );
      const res = await request(app)
        .post("/attest")
        .set("Content-Type", "application/json")
        .send(JSON.stringify({ keyId: "k", attestation: "x", nonce: "y".repeat(70_000) }));
      expect(res.status).toBe(413);
    });

    it("still returns 503 when onError throws", async () => {
      const store = new ThrowingStore("putNonce");
      const app = express();
      app.use(
        createAttestRouter({
          store,
          config: baseConfig,
          onError: () => {
            throw new Error("logging failed");
          },
        }),
      );
      const res = await request(app).get("/attest/challenge");
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
    });

    it("still returns 503 when async onError rejects", async () => {
      const store = new ThrowingStore("putNonce");
      const app = express();
      app.use(
        createAttestRouter({
          store,
          config: baseConfig,
          onError: async () => {
            throw new Error("async logging failed");
          },
        }),
      );
      const res = await request(app).get("/attest/challenge");
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
    });

    it("attestMiddleware returns 503 when the store throws during verify", async () => {
      const onError = vi.fn();
      const store = new ThrowingStore("consumeNonce");
      const deps = { store, config: baseConfig, onError };
      const handler = vi.fn((_req, res) => res.json({ ok: true }));
      const app = express();
      app.use(createAttestRouter(deps));
      app.post(
        "/transfer",
        ...attest(deps, {
          policy: require({ app: "genuine" }).onUnverified("deny").onFail("deny").build(),
        }),
        handler,
      );
      const res = await request(app)
        .post("/transfer")
        .set("X-Attest-Platform", "ios")
        .set("X-Attest-Nonce", "some-nonce")
        .set("X-Attest-Mock-Verdict", JSON.stringify(mockVerdict))
        .send("{}");
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
      expect(handler).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[1]).toEqual({ stage: "verify", cause: "dependency_failed" });
    });

    const realConfig = {
      mode: "real" as const,
      nonceTtlSec: 300,
      apple: { appIds: ["TEAM.com.example"], allowDevelopmentEnvironment: true },
    };

    function realProtectedApp(
      store: AttestStore,
      appleHooks: typeof stubAppleHooks,
      onError = vi.fn(),
    ) {
      const deps = { store, config: realConfig, appleHooks, onError };
      const handler = vi.fn((_req, res) => res.json({ ok: true }));
      const app = express();
      app.use(createAttestRouter(deps));
      app.post(
        "/transfer",
        ...attest(deps, {
          policy: require({ app: "genuine" }).onUnverified("deny").onFail("deny").build(),
        }),
        handler,
      );
      return { app, handler, onError };
    }

    function iosAssertionRequest(app: express.Express) {
      return request(app)
        .post("/transfer")
        .set("X-Attest-Platform", "ios")
        .set("X-Attest-Nonce", "some-nonce")
        .set("X-Attest-Key-Id", "kid")
        .set("X-Attest-Assertion", "dGVzdA==")
        .send("{}");
    }

    it("POST /attest returns 503 when saveKey throws", async () => {
      const onError = vi.fn();
      const app = express();
      app.use(
        createAttestRouter({
          store: new ThrowingStore("saveKey"),
          config: realConfig,
          appleHooks: {
            verifyAttestation: vi
              .fn()
              .mockResolvedValue({ publicKey: "pk", environment: "development" }),
            verifyAssertion: vi.fn(),
          },
          onError,
        }),
      );
      const res = await request(app).post("/attest").send(iosAttestBody);
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[1]).toEqual({ stage: "register", cause: "dependency_failed" });
    });

    it("protected route returns 503 when getKey throws (real mode, ios)", async () => {
      const { app, handler, onError } = realProtectedApp(
        new ThrowingStore("getKey"),
        { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() },
      );
      const res = await iosAssertionRequest(app);
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
      expect(handler).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[1]).toEqual({ stage: "verify", cause: "dependency_failed" });
    });

    it("protected route returns 503 when advanceCounter throws", async () => {
      const verifyAssertion = vi.fn().mockResolvedValue({ signCount: 1 });
      const { app, handler } = realProtectedApp(
        new ThrowingStore("advanceCounter"),
        { verifyAttestation: vi.fn(), verifyAssertion },
      );
      const res = await iosAssertionRequest(app);
      expect(verifyAssertion).toHaveBeenCalled();
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
      expect(handler).not.toHaveBeenCalled();
    });

    it("serves the next request after a store failure", async () => {
      const app = express();
      app.use(
        createAttestRouter({
          store: new ThrowingStore("putNonce"),
          config: baseConfig,
        }),
      );
      app.get("/health", (_req, res) => res.json({ ok: true }));
      expect((await request(app).get("/attest/challenge")).status).toBe(503);
      const health = await request(app).get("/health");
      expect(health.status).toBe(200);
      expect(health.body).toEqual({ ok: true });
    });

    it.each([
      ["a string", "boom"],
      ["a frozen object", Object.freeze({ code: 1 })],
      ["a null-prototype object", Object.create(null)],
      [
        "an object whose toString throws",
        {
          toString() {
            throw new Error("no string");
          },
        },
      ],
    ])("returns 503 when the store rejects with %s", async (_name, value) => {
      const store = new MemoryAttestStore();
      store.putNonce = () => Promise.reject(value);
      const app = express();
      app.use(createAttestRouter({ store, config: baseConfig }));
      const res = await request(app).get("/attest/challenge");
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
    });
  });

  describe("S8 — policy input and fail-closed dispatch", () => {
    const mockDeps = () => ({
      store: new MemoryAttestStore(),
      config: {
        mode: "mock" as const,
        nonceTtlSec: 300,
        apple: { appIds: ["TEAM.com.example"] },
      },
    });

    async function send(
      policy: Parameters<typeof attest>[1]["policy"],
      verdict: Verdict,
    ) {
      const deps = mockDeps();
      const handler = vi.fn((_req: express.Request, res: express.Response) => {
        res.json({ ok: true });
      });
      const app = express();
      app.use(createAttestRouter(deps));
      app.post("/transfer", ...attest(deps, { policy }), handler);
      const challenge = await request(app).get("/attest/challenge");
      const res = await request(app)
        .post("/transfer")
        .set("X-Attest-Platform", "ios")
        .set("X-Attest-Nonce", challenge.body.nonce)
        .set("X-Attest-Mock-Verdict", JSON.stringify(verdict))
        .send("{}");
      return { res, handler };
    }

    it("attest() accepts a builder without .build() and allows a good verdict", async () => {
      const { res, handler } = await send(
        require({ app: "genuine" }).onUnverified("deny").onFail("deny"),
        mockVerdict,
      );
      expect(res.status).toBe(200);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it("attest() with a builder without .build() denies an untrusted verdict", async () => {
      const { res, handler } = await send(
        require({ app: "genuine" }).onUnverified("deny").onFail("deny"),
        { ...mockVerdict, trusted: false, reasons: ["DEVICE_INTEGRITY_LOW"] },
      );
      expect(res.status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
    });

    it.each(["Deny", "block"])(
      "attest() throws at construction for onFail %s",
      (action) => {
        expect(() =>
          attest(mockDeps(), {
            policy: { requirements: {}, onUnverified: "deny", onFail: action } as never,
          }),
        ).toThrow(/attest: invalid policy/);
      },
    );

    it("attest() throws at construction when onFail is missing", () => {
      expect(() =>
        attest(mockDeps(), {
          policy: { requirements: {}, onUnverified: "deny" } as never,
        }),
      ).toThrow(/attest: invalid policy/);
    });

    it("attestMiddleware() validates the policy too", () => {
      expect(() =>
        attestMiddleware(mockDeps(), {
          policy: { requirements: {}, onUnverified: "Allow", onFail: "deny" } as never,
        }),
      ).toThrow(/attest: invalid policy/);
    });
  });
});
