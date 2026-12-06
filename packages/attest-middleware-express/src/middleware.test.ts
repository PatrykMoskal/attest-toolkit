import { require, type Verdict } from "attest-core";
import { MemoryAttestStore } from "attest-store-memory";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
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

describe("attest middleware", () => {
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
});