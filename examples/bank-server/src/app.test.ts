import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createBankServer } from "./app.js";

type Env = Record<string, string | undefined>;

describe("createBankServer", () => {
  const saved = {
    NODE_ENV: process.env.NODE_ENV,
    ATTEST_ALLOW_MOCK: process.env.ATTEST_ALLOW_MOCK,
  };
  const open: Array<{ close(): Promise<void> }> = [];

  // attest-middleware-express reads the guardrail env from process.env, so mirror it there.
  function build(env: Env) {
    process.env.NODE_ENV = env.NODE_ENV;
    process.env.ATTEST_ALLOW_MOCK = env.ATTEST_ALLOW_MOCK;
    const server = createBankServer(env);
    open.push(server);
    return server;
  }

  beforeEach(() => {
    delete process.env.NODE_ENV;
    delete process.env.ATTEST_ALLOW_MOCK;
  });

  afterEach(async () => {
    await Promise.all(open.splice(0).map((s) => s.close()));
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const mockEnv = { ATTEST_MODE: "mock", ATTEST_ALLOW_MOCK: "1", NODE_ENV: "development" };

  it("real mode with no platform env throws at startup (S10)", () => {
    expect(() => build({ NODE_ENV: "production" })).toThrow(/at least one platform verifier/);
  });

  it("mock mode without ATTEST_ALLOW_MOCK throws (K13)", () => {
    expect(() => build({ ATTEST_MODE: "mock", NODE_ENV: "development" })).toThrow(
      /ATTEST_ALLOW_MOCK=1/,
    );
  });

  it("invalid Google credentials JSON throws without echoing the value", () => {
    const env = {
      NODE_ENV: "production",
      GOOGLE_APPLICATION_CREDENTIALS_JSON: "{not-json-SECRET",
      ANDROID_PACKAGE: "com.bankhost",
      GCP_PROJECT_NUMBER: "123",
    };
    expect(() => build(env)).toThrow(/GOOGLE_APPLICATION_CREDENTIALS_JSON/);
    expect(() => build(env)).not.toThrow(/SECRET/);
  });

  it("Apple-only real config starts; an android request is unverified and denied", async () => {
    const { app } = build({ NODE_ENV: "production", APPLE_APP_ID: "TEAM123456.com.bankhost" });
    const res = await request(app).post("/transfer").set("X-Attest-Platform", "android").send({});
    expect(res.status).toBe(403);
    expect(Object.keys(res.body).sort()).toEqual(["error", "reasons"]);
    expect(res.body).not.toHaveProperty("verdict");
  });

  it("mock success response has no verdict", async () => {
    const { app, mode } = build(mockEnv);
    expect(mode).toBe("mock");
    const { nonce } = (await request(app).get("/attest/challenge")).body;
    const verdict = {
      trusted: true,
      platform: "ios",
      app: "genuine",
      device: "strong",
      risk: "low",
      reasons: [],
      raw: {},
    };
    const res = await request(app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", nonce)
      .set("X-Attest-Key-Id", "mock-key")
      .set("X-Attest-Mock-Verdict", JSON.stringify(verdict))
      .send({ amount: 10 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", amount: 10 });
    expect(res.body).not.toHaveProperty("verdict");
  });

  it(
    "unreachable REDIS_URL gives 503 attest_unavailable, not a hang",
    { timeout: 5000 },
    async () => {
      const { app } = build({ ...mockEnv, REDIS_URL: "redis://127.0.0.1:1" });
      const res = await request(app).get("/attest/challenge");
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
    },
  );
});
