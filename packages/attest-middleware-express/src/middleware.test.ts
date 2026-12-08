import { require, type Verdict } from "attest-core";
import { MemoryAttestStore } from "attest-store-memory";
import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attest,
  attestMiddleware,
  createAttestRouter,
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
        allowDevelopmentEnvironment: true,
      },
      appleHooks: stubAppleHooks,
    }),
  );
  return app;
}

describe("attest middleware", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns NONCE_REUSED on POST /attest when nonce was consumed", async () => {
    const store = new MemoryAttestStore();
    const nonce = "nonce-reused";
    await store.putNonce(nonce, 300);
    await store.consumeNonce(nonce);
    const app = attestRouterApp(store);
    const res = await request(app)
      .post("/attest")
      .send({ ...iosAttestBody, nonce });
    expect(res.status).toBe(401);
    expect(res.body.reason).toBe("NONCE_REUSED");
  });

  it("returns NONCE_EXPIRED on POST /attest when nonce expired", async () => {
    vi.useFakeTimers();
    const store = new MemoryAttestStore();
    const nonce = "nonce-expired";
    await store.putNonce(nonce, 300);
    vi.advanceTimersByTime(301_000);
    const app = attestRouterApp(store);
    const res = await request(app)
      .post("/attest")
      .send({ ...iosAttestBody, nonce });
    expect(res.status).toBe(401);
    expect(res.body.reason).toBe("NONCE_EXPIRED");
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
          allowDevelopmentEnvironment: true,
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
        allowDevelopmentEnvironment: true,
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
        allowDevelopmentEnvironment: true,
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
    expect(res.body.verdict.trusted).toBe(false);
    expect(res.body.reasons).toContain("HASH_MISMATCH");
  });

  it("rejects invalid mock verdict header", async () => {
    const store = new MemoryAttestStore();
    const deps = {
      store,
      config: {
        mode: "mock" as const,
        nonceTtlSec: 300,
        allowDevelopmentEnvironment: true,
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
    expect(res.body.verdict.trusted).toBe(false);
    expect(res.body.reasons.length).toBeGreaterThan(0);
    expect(res.body.reasons).toContain("SIGNATURE_INVALID");
  });

  it("rejects reused nonce", async () => {
    const store = new MemoryAttestStore();
    const deps = {
      store,
      config: {
        mode: "mock" as const,
        nonceTtlSec: 300,
        allowDevelopmentEnvironment: true,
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
        allowDevelopmentEnvironment: true,
      },
    });
    const policy = require({ app: "genuine" })
      .onUnverified("deny")
      .onFail("deny")
      .build();

    async function postAttest(app: express.Express, store: MemoryAttestStore) {
      await store.putNonce("n1", 300);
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
});
