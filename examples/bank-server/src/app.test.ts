import { Redis } from "ioredis";
import net from "node:net";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBankServer } from "./app.js";

type Env = Record<string, string | undefined>;

describe("createBankServer", () => {
  const saved = {
    NODE_ENV: process.env.NODE_ENV,
    ATTEST_ALLOW_MOCK: process.env.ATTEST_ALLOW_MOCK,
  };
  const open: Array<{ close(): Promise<void> }> = [];

  // @attest-toolkit/middleware-express reads the guardrail env from process.env, so mirror it there.
  function build(env: Env) {
    for (const k of ["NODE_ENV", "ATTEST_ALLOW_MOCK"] as const) {
      if (env[k] === undefined) delete process.env[k];
      else process.env[k] = env[k];
    }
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

  it("TRUST_PROXY reaches the attest config: X-Forwarded-For gets its own rate-limit bucket", async () => {
    const { app } = build({ ...mockEnv, TRUST_PROXY: "1" });
    const challenge = (ip: string) =>
      request(app).get("/attest/challenge").set("X-Forwarded-For", ip);
    for (let i = 0; i < 120; i++) await challenge("203.0.113.1");
    expect((await challenge("203.0.113.1")).status).toBe(429);
    expect((await challenge("203.0.113.2")).status).toBe(200);
  });

  it("Apple-only real config starts; an android request is unverified and denied", async () => {
    const { app } = build({ NODE_ENV: "production", APPLE_APP_ID: "TEAM123456.com.bankhost" });
    const res = await request(app).post("/transfer").set("X-Attest-Platform", "android").send({});
    expect(res.status).toBe(403);
    expect(Object.keys(res.body).sort()).toEqual(["error", "reasons"]);
    expect(res.body).not.toHaveProperty("verdict");
  });

  it("APPLE_VALIDATION_CATEGORIES sets allowedValidationCategories", () => {
    const base = { NODE_ENV: "production", APPLE_APP_ID: "TEAM123456.com.bankhost" };
    expect(build({ ...base, APPLE_VALIDATION_CATEGORIES: "2, 4" }).config.apple).toMatchObject({
      allowedValidationCategories: [2, 4],
    });
    expect(build(base).config.apple).toMatchObject({ allowedValidationCategories: [4] });
    expect(() => build({ ...base, APPLE_VALIDATION_CATEGORIES: "x" })).toThrow(
      /APPLE_VALIDATION_CATEGORIES/,
    );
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

  it(
    "answers 503 when Redis accepts connections but never replies",
    { timeout: 8000 },
    async () => {
      // Answers the ioredis init commands so the client reaches ready, then goes silent.
      const sockets: net.Socket[] = [];
      let infoAnswered!: () => void;
      const ready = new Promise<void>((r) => (infoAnswered = r));
      const fake = net.createServer((sock) => {
        sockets.push(sock);
        sock.on("error", () => {});
        sock.on("data", (d) => {
          // Reply per command, in order, matching RESP bulk strings so SETINFO is not read as INFO.
          for (const m of String(d).matchAll(/\$7\r\nSETINFO|\$4\r\nINFO/gi)) {
            const isSetinfo = /SETINFO/i.test(m[0]);
            sock.write(isSetinfo ? "+OK\r\n" : "$9\r\nloading:0\r\n");
            if (!isSetinfo) infoAnswered();
          }
          // GET/EVAL/QUIT are never answered.
        });
      });
      await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
      try {
        const { port } = fake.address() as net.AddressInfo;
        const { app } = build({ ...mockEnv, REDIS_URL: `redis://127.0.0.1:${port}` });
        await ready;
        const start = Date.now();
        const res = await request(app).get("/attest/challenge?purpose=assert");
        expect(res.status).toBe(503);
        // Must wait for commandTimeout, not fast-fail through the offline queue.
        expect(Date.now() - start).toBeGreaterThanOrEqual(1500);
      } finally {
        // Close the bank server first so its client stops reconnecting.
        await Promise.all(open.splice(0).map((s) => s.close()));
        sockets.forEach((s) => s.destroy());
        await new Promise((r) => fake.close(r));
      }
    },
  );

  it("close() stops a Redis client that is still connecting", async () => {
    const disconnect = vi.spyOn(Redis.prototype, "disconnect");
    try {
      const server = build({ ...mockEnv, REDIS_URL: "redis://127.0.0.1:1" });
      await server.close();
      expect(disconnect).toHaveBeenCalled();
    } finally {
      disconnect.mockRestore();
    }
  });
});
