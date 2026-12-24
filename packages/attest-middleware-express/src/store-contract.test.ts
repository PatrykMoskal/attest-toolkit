import type { AppleVerifyHooks } from "@attest-toolkit/apple";
import { require, type AttestServerConfig, type Verdict } from "@attest-toolkit/core";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi, type MockedObject } from "vitest";
import { attest, createAttestRouter } from "./middleware.js";

beforeEach(() => vi.stubEnv("ATTEST_ALLOW_MOCK", "1"));
afterEach(() => vi.unstubAllEnvs());

const apple = { appIds: ["TEAM.com.example"], allowDevelopmentEnvironment: true };
const policy = require({ app: "genuine" }).onUnverified("deny").onFail("deny");
const goodVerdict: Verdict = {
  trusted: true,
  platform: "ios",
  app: "genuine",
  device: "strong",
  risk: "low",
  reasons: [],
  raw: {},
};
const attestBody = { keyId: "kid", attestation: "dGVzdA==" };

function build(config: AttestServerConfig, appleHooks: MockedObject<AppleVerifyHooks>) {
  const store = new MemoryAttestStore();
  const deps = { store, config, appleHooks };
  const handler = vi.fn((_req: express.Request, res: express.Response) => {
    res.json({ ok: true });
  });
  const app = express();
  app.use(createAttestRouter(deps));
  app.post("/transfer", ...attest(deps, { policy }), handler);
  return { app, store, handler };
}

const hooks = (): MockedObject<AppleVerifyHooks> => ({
  verifyAttestation: vi
    .fn<AppleVerifyHooks["verifyAttestation"]>()
    .mockResolvedValue({ publicKey: "pk", environment: "development" }),
  verifyAssertion: vi.fn(),
});

async function challenge(app: express.Express, purpose?: string) {
  const res = await request(app).get(
    purpose ? `/attest/challenge?purpose=${purpose}` : "/attest/challenge",
  );
  return res.body.nonce as string;
}

describe("S13 — nonce purpose (K9)", () => {
  it("a registration nonce used on an assertion gives NONCE_UNKNOWN", async () => {
    const { app, handler } = build({ mode: "mock", apple }, hooks());
    const nonce = await challenge(app, "attest");
    const res = await request(app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", nonce)
      .set("X-Attest-Mock-Verdict", JSON.stringify(goodVerdict))
      .send("{}");
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["NONCE_UNKNOWN"] });
    expect(handler).not.toHaveBeenCalled();
  });

  it("an assertion nonce used on POST /attest gives NONCE_UNKNOWN", async () => {
    const { app } = build({ mode: "mock", apple }, hooks());
    const nonce = await challenge(app);
    const res = await request(app)
      .post("/attest")
      .send({ ...attestBody, nonce });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["NONCE_UNKNOWN"] });
  });

  it("GET /attest/challenge?purpose=bogus gives 400 invalid_request", async () => {
    const { app } = build({ mode: "mock", apple }, hooks());
    const res = await request(app).get("/attest/challenge?purpose=bogus");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalid_request", reasons: [] });
  });
});

describe("S13 — key record (K11)", () => {
  it("POST /attest for an existing keyId gives 409 key_exists", async () => {
    const { app } = build({ mode: "mock", apple }, hooks());
    const first = await request(app)
      .post("/attest")
      .send({ ...attestBody, nonce: await challenge(app, "attest") });
    expect(first.status).toBe(204);
    const second = await request(app)
      .post("/attest")
      .send({ ...attestBody, nonce: await challenge(app, "attest") });
    expect(second.status).toBe(409);
    expect(second.body).toEqual({ error: "key_exists", reasons: [] });
  });

  it("registration stores environment from the attestation", async () => {
    const { app, store } = build({ mode: "mock", apple }, hooks());
    await request(app)
      .post("/attest")
      .send({ ...attestBody, nonce: await challenge(app, "attest") });
    expect(await store.getKey("kid")).toMatchObject({
      publicKey: "pk",
      counter: 0,
      environment: "development",
      createdAt: expect.any(Number),
    });
  });
});

describe("S13 — counter rule (K10)", () => {
  async function assertWith(app: express.Express) {
    const nonce = await challenge(app);
    return request(app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", nonce)
      .set("X-Attest-Key-Id", "kid")
      .set("X-Attest-Assertion", "dGVzdA==")
      .send("{}");
  }

  async function realApp() {
    const h = hooks();
    const built = build({ mode: "real", apple }, h);
    await built.store.saveKey("kid", {
      publicKey: "pk",
      counter: 4,
      environment: "production",
      createdAt: 0,
    });
    return { ...built, h };
  }

  it.each([
    [5, 6],
    [6, 5],
  ])("parallel assertions with counters %i then %i both pass", async (a, b) => {
    const { app, store, handler, h } = await realApp();
    // Both requests read the stored counter (4) before either advances it.
    const counts = [a, b];
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    h.verifyAssertion.mockImplementation(async () => {
      const signCount = counts[calls++]!;
      if (calls === 2) release();
      await gate;
      return { signCount };
    });
    const [r1, r2] = await Promise.all([assertWith(app), assertWith(app)]);
    expect([r1.body, r2.body]).toEqual([{ ok: true }, { ok: true }]);
    expect(handler).toHaveBeenCalledTimes(2);
    expect((await store.getKey("kid"))?.counter).toBe(6);
  });

  it("a later sequential request with an older counter is COUNTER_REGRESSED", async () => {
    const { app, h } = await realApp();
    h.verifyAssertion.mockResolvedValueOnce({ signCount: 6 });
    expect((await assertWith(app)).status).toBe(200);
    h.verifyAssertion.mockResolvedValueOnce({ signCount: 5 });
    const res = await assertWith(app);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["COUNTER_REGRESSED"] });
  });

  it("a key deleted between read and advance gives KEY_UNKNOWN", async () => {
    const { app, store, h } = await realApp();
    h.verifyAssertion.mockImplementationOnce(async () => {
      await store.deleteKey("kid");
      return { signCount: 5 };
    });
    const res = await assertWith(app);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "attest_key_unknown", reasons: ["KEY_UNKNOWN"] });
  });
});

describe("A5 — environment and validation category", () => {
  const prodApple = { appIds: ["TEAM.com.example"], allowDevelopmentEnvironment: false };

  async function register(app: express.Express) {
    return request(app)
      .post("/attest")
      .send({ ...attestBody, nonce: await challenge(app, "attest") });
  }

  async function assertWith(app: express.Express) {
    const nonce = await challenge(app);
    return request(app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", nonce)
      .set("X-Attest-Key-Id", "kid")
      .set("X-Attest-Assertion", "dGVzdA==")
      .send("{}");
  }

  it("registration stores validationCategory in the key record", async () => {
    const h = hooks();
    h.verifyAttestation.mockResolvedValue({
      publicKey: "pk",
      environment: "production",
      validationCategory: 2,
    });
    const { app, store } = build(
      { mode: "real", apple: { ...prodApple, allowedValidationCategories: [2, 4] } },
      h,
    );
    expect((await register(app)).status).toBe(204);
    expect(await store.getKey("kid")).toMatchObject({
      environment: "production",
      validationCategory: 2,
    });
    expect(h.verifyAttestation.mock.calls[0]?.[0]).toMatchObject({
      allowedValidationCategories: [2, 4],
    });
  });

  it("registration with a TestFlight category under the default [4] gives ENVIRONMENT_MISMATCH", async () => {
    const h = hooks();
    h.verifyAttestation.mockResolvedValue({
      publicKey: "pk",
      environment: "production",
      validationCategory: 2,
    });
    const { app, store } = build({ mode: "real", apple: prodApple }, h);
    const res = await register(app);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["ENVIRONMENT_MISMATCH"] });
    expect(await store.getKey("kid")).toBeNull();
  });

  it("an assertion with a stored development key in a production config gives ENVIRONMENT_MISMATCH", async () => {
    const h = hooks();
    h.verifyAssertion.mockResolvedValue({ signCount: 1 });
    const { app, store, handler } = build({ mode: "real", apple: prodApple }, h);
    await store.saveKey("kid", {
      publicKey: "pk",
      counter: 0,
      environment: "development",
      createdAt: 0,
    });
    const res = await assertWith(app);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["ENVIRONMENT_MISMATCH"] });
    expect(handler).not.toHaveBeenCalled();
  });

  it("an assertion with a stored category outside allowedValidationCategories gives ENVIRONMENT_MISMATCH", async () => {
    const h = hooks();
    h.verifyAssertion.mockResolvedValue({ signCount: 1 });
    const { app, store, handler } = build({ mode: "real", apple: prodApple }, h);
    await store.saveKey("kid", {
      publicKey: "pk",
      counter: 0,
      environment: "production",
      validationCategory: 2,
      createdAt: 0,
    });
    const res = await assertWith(app);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["ENVIRONMENT_MISMATCH"] });
    expect(handler).not.toHaveBeenCalled();
  });

  it("a development key under a development config passes require({ app: genuine }) with 200", async () => {
    const h = hooks();
    h.verifyAssertion.mockResolvedValue({ signCount: 1 });
    const { app, store, handler } = build({ mode: "real", apple }, h);
    await store.saveKey("kid", {
      publicKey: "pk",
      counter: 0,
      environment: "development",
      createdAt: 0,
    });
    const res = await assertWith(app);
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
