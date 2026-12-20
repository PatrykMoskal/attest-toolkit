import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Redis } from "ioredis";
import net from "node:net";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeClientHash, encodeClientHashBase64 } from "@attest-toolkit/core";
import { createBankServer, startupLine } from "./app.js";

// Fake Play Integrity decode: the "token" is the base64url JSON payload (the server checks the token charset).
vi.mock("@attest-toolkit/google", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@attest-toolkit/google")>()),
  createGoogleApiDecodeHooks: () => ({
    decodeToken: async (token: string) =>
      JSON.parse(Buffer.from(token, "base64url").toString()) as object,
  }),
}));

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

  it("startupLine shows mode, trust proxy and recording state, never the record path", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const bank = build({ ...mockEnv, TRUST_PROXY: "1", ATTEST_RECORD_DIR: "/tmp/secret-dir" });
    const line = startupLine(3001, bank);
    expect(line).toBe(
      "bank-server listening on :3001 (attest mode=mock, trust proxy=1, recording=off)",
    );
    expect(line).not.toContain("/tmp/secret-dir");
    log.mockRestore();
  });

  it("startupLine says trust proxy=off when TRUST_PROXY is unset", () => {
    expect(startupLine(3001, build(mockEnv))).toContain("trust proxy=off");
  });

  it("startupLine says recording=on in real mode with Google hooks and a record dir", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bank-startup-"));
    const bank = build({
      NODE_ENV: "development",
      ANDROID_PACKAGE: "com.bankhost",
      GCP_PROJECT_NUMBER: "123",
      GOOGLE_APPLICATION_CREDENTIALS_JSON: "{}",
      TRUST_PROXY: "1",
      ATTEST_RECORD_DIR: dir,
    });
    expect(bank.recording).toBe(true);
    const line = startupLine(3001, bank);
    expect(line).toBe(
      "bank-server listening on :3001 (attest mode=real, trust proxy=1, recording=on)",
    );
    expect(line).not.toContain(dir);
  });

  it("refuses to start recording into a missing directory or a file, without echoing the path", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bank-startup-"));
    const file = join(dir, "a-file");
    await writeFile(file, "");
    const realEnv = {
      NODE_ENV: "development",
      ANDROID_PACKAGE: "com.bankhost",
      GCP_PROJECT_NUMBER: "123",
      GOOGLE_APPLICATION_CREDENTIALS_JSON: "{}",
    };
    for (const target of [join(dir, "missing"), file]) {
      let message = "";
      try {
        build({ ...realEnv, ATTEST_RECORD_DIR: target });
      } catch (err) {
        message = (err as Error).message;
      }
      expect(message).toBe("ATTEST_RECORD_DIR is not a writable directory");
    }
  });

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

  it("Apple-only real config starts; an android request is unverified and steps up", async () => {
    const { app } = build({ NODE_ENV: "production", APPLE_APP_ID: "TEAM123456.com.bankhost" });
    const res = await request(app).post("/transfer").set("X-Attest-Platform", "android").send({});
    expect(res.status).toBe(428);
    expect(Object.keys(res.body).sort()).toEqual(["error", "reasons"]);
    expect(res.body).not.toHaveProperty("verdict");
  });

  it("development /debug/wire echoes the exact path and bytes", async () => {
    const { app } = build(mockEnv);
    const res = await request(app)
      .post("/debug/wire/caf%C3%A9%20x?to=a%2Fb&n=1")
      .set("Content-Type", "application/octet-stream")
      .send(Buffer.from([0x00, 0x7f, 0x80, 0xc3, 0xa9, 0xff]));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      path: "/debug/wire/caf%C3%A9%20x?to=a%2Fb&n=1",
      bodyB64: "AH+Aw6n/",
      contentType: "application/octet-stream",
    });
  });

  it("ATTEST_RECORD_DIR in mock mode says nothing will be recorded", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    build({ ...mockEnv, ATTEST_RECORD_DIR: "/tmp/unused" });
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/nothing is recorded/));
    for (const arg of log.mock.calls.flat()) expect(String(arg)).not.toContain("/tmp/unused");
    log.mockRestore();
  });

  it("/debug/wire is 404 in production", async () => {
    const { app } = build({ NODE_ENV: "production", APPLE_APP_ID: "TEAM123456.com.bankhost" });
    const res = await request(app).post("/debug/wire/text").send("x");
    expect(res.status).toBe(404);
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

  const mockVerdict = (platform: "ios" | "android", app: string, reasons: string[] = []) =>
    JSON.stringify({
      trusted: true,
      platform,
      app,
      device: "strong",
      risk: "low",
      reasons,
      raw: {},
    });

  async function mockTransfer(env: Env, platform: string, verdict?: string) {
    const { app } = build(env);
    const { nonce } = (await request(app).get("/attest/challenge")).body;
    let req = request(app)
      .post("/transfer")
      .set("X-Attest-Platform", platform)
      .set("X-Attest-Nonce", nonce)
      .set("X-Attest-Key-Id", "mock-key");
    if (verdict) req = req.set("X-Attest-Mock-Verdict", verdict);
    return req.send({ amount: 10 });
  }

  it("with DEMO_ALLOW_SIDELOAD, an iOS verdict that is not genuine still gives 428", async () => {
    const res = await mockTransfer(
      { ...mockEnv, DEMO_ALLOW_SIDELOAD: "1" },
      "ios",
      mockVerdict("ios", "unknown"),
    );
    expect(res.status).toBe(428);
    expect(res.body.error).toBe("attest_step_up");
  });

  it("with DEMO_ALLOW_SIDELOAD, an Android unrecognized verdict gives 200", async () => {
    const res = await mockTransfer(
      { ...mockEnv, DEMO_ALLOW_SIDELOAD: "1" },
      "android",
      mockVerdict("android", "unrecognized", ["APP_UNRECOGNIZED"]),
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", amount: 10 });
  });

  it("with DEMO_ALLOW_SIDELOAD, the unverified marker still gives 428", async () => {
    const res = await mockTransfer({ ...mockEnv, DEMO_ALLOW_SIDELOAD: "1" }, "unverified");
    expect(res.status).toBe(428);
    expect(res.body.error).toBe("attest_step_up");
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

describe("R3 demo policy (real mode, fake Android hooks)", () => {
  const env = {
    NODE_ENV: "production",
    ANDROID_PACKAGE: "com.bankhost",
    GCP_PROJECT_NUMBER: "123",
    GOOGLE_APPLICATION_CREDENTIALS_JSON: "{}",
  };
  const body = '{"amount":10}';
  const open: Array<{ close(): Promise<void> }> = [];
  afterEach(async () => {
    await Promise.all(open.splice(0).map((s) => s.close()));
  });

  async function setup() {
    const server = createBankServer(env);
    open.push(server);
    const nonce = (await request(server.app).get("/attest/challenge")).body.nonce as string;
    return { app: server.app, nonce };
  }

  type TokenOverrides = {
    app?: string;
    device?: string[];
    pkg?: string;
  };

  // What the device signs: a token bound to the hash of the body it signed.
  async function token(nonce: string, signedBody: string, overrides: TokenOverrides = {}) {
    const pkg = overrides.pkg ?? "com.bankhost";
    const hash = await computeClientHash(
      "POST",
      "/transfer",
      nonce,
      new TextEncoder().encode(signedBody),
    );
    const payload = {
      requestDetails: {
        timestampMillis: String(Date.now()),
        requestHash: encodeClientHashBase64(hash),
        requestPackageName: pkg,
      },
      appIntegrity: {
        appRecognitionVerdict: overrides.app ?? "PLAY_RECOGNIZED",
        packageName: pkg,
      },
      deviceIntegrity: {
        deviceRecognitionVerdict: overrides.device ?? ["MEETS_DEVICE_INTEGRITY"],
      },
    };
    return Buffer.from(JSON.stringify(payload)).toString("base64url");
  }

  const send = (app: Parameters<typeof request>[0], nonce: string, tok: string, sent: string) =>
    request(app)
      .post("/transfer")
      .set("Content-Type", "application/json")
      .set("X-Attest-Platform", "android")
      .set("X-Attest-Nonce", nonce)
      .set("X-Attest-Token", tok)
      .send(sent);

  it("a genuine request gives 200", async () => {
    const { app, nonce } = await setup();
    const res = await send(app, nonce, await token(nonce, body), body);
    expect(res.body).toEqual({ status: "ok", amount: 10 });
    expect(res.status).toBe(200);
  });

  it("a tampered body gives 403 HASH_MISMATCH", async () => {
    const { app, nonce } = await setup();
    const res = await send(app, nonce, await token(nonce, body), '{"amount":99999}');
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["HASH_MISMATCH"] });
  });

  it("a replay gives 200 then 403 NONCE_REUSED", async () => {
    const { app, nonce } = await setup();
    const tok = await token(nonce, body);
    expect((await send(app, nonce, tok, body)).status).toBe(200);
    const second = await send(app, nonce, tok, body);
    expect(second.status).toBe(403);
    expect(second.body).toEqual({ error: "attest_denied", reasons: ["NONCE_REUSED"] });
  });

  it("ATTEST_RECORD_DIR in production refuses to start without echoing the path", () => {
    const run = () =>
      createBankServer({ ...env, NODE_ENV: "production", ATTEST_RECORD_DIR: "/secret/dir" });
    expect(run).toThrow("ATTEST_RECORD_DIR is development-only");
    expect(run).not.toThrow(/secret/);
  });

  it("ATTEST_RECORD_DIR in development records a protected Android request", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bank-rec-"));
    const server = createBankServer({ ...env, NODE_ENV: "development", ATTEST_RECORD_DIR: dir });
    open.push(server);
    const nonce = (await request(server.app).get("/attest/challenge")).body.nonce as string;
    const res = await send(server.app, nonce, await token(nonce, body), body);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", amount: 10 });
    await vi.waitFor(async () => {
      expect((await readdir(dir)).length).toBe(1);
    });
    const files = await readdir(dir);
    expect(files[0]).toMatch(/^android-token-/);
  });

  it("an unverified request gives 428 step-up", async () => {
    const { app, nonce } = await setup();
    const res = await request(app)
      .post("/transfer")
      .set("Content-Type", "application/json")
      .set("X-Attest-Platform", "unverified")
      .set("X-Attest-Nonce", nonce)
      .send(body);
    expect(res.status).toBe(428);
    expect(res.body.error).toBe("attest_step_up");
  });
});

describe("DEMO_ALLOW_SIDELOAD (development only)", () => {
  const baseEnv = {
    NODE_ENV: "development",
    ANDROID_PACKAGE: "com.bankhost",
    GCP_PROJECT_NUMBER: "123",
    GOOGLE_APPLICATION_CREDENTIALS_JSON: "{}",
  };
  const body = '{"amount":10}';
  const open: Array<{ close(): Promise<void> }> = [];
  afterEach(async () => {
    await Promise.all(open.splice(0).map((s) => s.close()));
  });

  type TokenOverrides = { app?: string; device?: string[]; pkg?: string; timestampMillis?: number };

  async function token(nonce: string, signedBody: string, overrides: TokenOverrides = {}) {
    const pkg = overrides.pkg ?? "com.bankhost";
    const hash = await computeClientHash(
      "POST",
      "/transfer",
      nonce,
      new TextEncoder().encode(signedBody),
    );
    const payload = {
      requestDetails: {
        timestampMillis: String(overrides.timestampMillis ?? Date.now()),
        requestHash: encodeClientHashBase64(hash),
        requestPackageName: pkg,
      },
      appIntegrity: {
        appRecognitionVerdict: overrides.app ?? "PLAY_RECOGNIZED",
        packageName: pkg,
      },
      deviceIntegrity: {
        deviceRecognitionVerdict: overrides.device ?? ["MEETS_DEVICE_INTEGRITY"],
      },
    };
    return Buffer.from(JSON.stringify(payload)).toString("base64url");
  }

  const send = (
    app: Parameters<typeof request>[0],
    nonce: string,
    tok: string,
    sent: string,
    platform = "android",
  ) =>
    request(app)
      .post("/transfer")
      .set("Content-Type", "application/json")
      .set("X-Attest-Platform", platform)
      .set("X-Attest-Nonce", nonce)
      .set("X-Attest-Token", tok)
      .send(sent);

  async function setup(extra: Env = {}) {
    const server = createBankServer({ ...baseEnv, ...extra });
    open.push(server);
    const nonce = (await request(server.app).get("/attest/challenge")).body.nonce as string;
    return { app: server.app, nonce, bank: server };
  }

  it("without the switch, a sideloaded app gives 428 step-up", async () => {
    const { app, nonce } = await setup();
    const res = await send(
      app,
      nonce,
      await token(nonce, body, { app: "UNRECOGNIZED_VERSION" }),
      body,
    );
    expect(res.status).toBe(428);
    expect(res.body.error).toBe("attest_step_up");
    expect(res.body.reasons).toContain("APP_UNRECOGNIZED");
  });

  it("with DEMO_ALLOW_SIDELOAD=1, a sideloaded app on a strong device gives 200", async () => {
    const { app, nonce } = await setup({ DEMO_ALLOW_SIDELOAD: "1" });
    const res = await send(
      app,
      nonce,
      await token(nonce, body, { app: "UNRECOGNIZED_VERSION" }),
      body,
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", amount: 10 });
  });

  it("with the switch, a tampered body still gives 403 HASH_MISMATCH", async () => {
    const { app, nonce } = await setup({ DEMO_ALLOW_SIDELOAD: "1" });
    const res = await send(app, nonce, await token(nonce, body), '{"amount":99999}');
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["HASH_MISMATCH"] });
  });

  it("with the switch, a replay still gives 200 then 403 NONCE_REUSED", async () => {
    const { app, nonce } = await setup({ DEMO_ALLOW_SIDELOAD: "1" });
    const tok = await token(nonce, body, { app: "UNRECOGNIZED_VERSION" });
    expect((await send(app, nonce, tok, body)).status).toBe(200);
    const second = await send(app, nonce, tok, body);
    expect(second.status).toBe(403);
    expect(second.body).toEqual({ error: "attest_denied", reasons: ["NONCE_REUSED"] });
  });

  it("with the switch, a basic-integrity device still gives 428", async () => {
    const { app, nonce } = await setup({ DEMO_ALLOW_SIDELOAD: "1" });
    const res = await send(
      app,
      nonce,
      await token(nonce, body, {
        app: "UNRECOGNIZED_VERSION",
        device: ["MEETS_BASIC_INTEGRITY"],
      }),
      body,
    );
    expect(res.status).toBe(428);
    expect(res.body.error).toBe("attest_step_up");
  });

  it("with the switch, an android claim without a token is denied", async () => {
    const { app, nonce } = await setup({ DEMO_ALLOW_SIDELOAD: "1" });
    const res = await request(app)
      .post("/transfer")
      .set("Content-Type", "application/json")
      .set("X-Attest-Platform", "android")
      .set("X-Attest-Nonce", nonce)
      .send(body);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["SIGNATURE_INVALID"] });
  });

  it("with the switch, an expired token is still denied with 403", async () => {
    const { app, nonce } = await setup({ DEMO_ALLOW_SIDELOAD: "1" });
    const tok = await token(nonce, body, {
      app: "UNRECOGNIZED_VERSION",
      timestampMillis: Date.now() - 600_000,
    });
    const res = await send(app, nonce, tok, body);
    expect(res.status).toBe(403);
    expect(res.body.reasons).toContain("TOKEN_EXPIRED");
  });

  it("with the switch, a platform header that is not exactly android does not get 200", async () => {
    // Case variant, then the header sent twice (Node joins it as "android, android").
    // The middleware routes platforms by exact match, so neither reaches the Android
    // verifier: the switch must never turn them into 200.
    for (const platform of ["Android", "android, android"]) {
      const { app, nonce } = await setup({ DEMO_ALLOW_SIDELOAD: "1" });
      const tok = await token(nonce, body, { app: "UNRECOGNIZED_VERSION" });
      const res = await send(app, nonce, tok, body, platform);
      expect(res.status).not.toBe(200);
      expect([403, 428]).toContain(res.status);
    }
  });

  it("with the switch, a package mismatch is denied with 403", async () => {
    const { app, nonce } = await setup({ DEMO_ALLOW_SIDELOAD: "1" });
    const res = await send(
      app,
      nonce,
      await token(nonce, body, { pkg: "com.other", app: "PLAY_RECOGNIZED" }),
      body,
    );
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["APP_UNRECOGNIZED"] });
  });

  it("refuses DEMO_ALLOW_SIDELOAD in production without echoing it", () => {
    const run = () =>
      createBankServer({
        NODE_ENV: "production",
        DEMO_ALLOW_SIDELOAD: "1",
        ANDROID_PACKAGE: "com.bankhost",
        GCP_PROJECT_NUMBER: "123",
        GOOGLE_APPLICATION_CREDENTIALS_JSON: "{}",
      });
    expect(run).toThrow("DEMO_ALLOW_SIDELOAD is development-only");
    expect(run).not.toThrow(/DEMO_ALLOW_SIDELOAD=1/);
  });

  it.each(["true", "0"])("refuses a DEMO_ALLOW_SIDELOAD value other than 1 (%s)", (value) => {
    const run = () => createBankServer({ ...baseEnv, DEMO_ALLOW_SIDELOAD: value });
    expect(run).toThrow("DEMO_ALLOW_SIDELOAD must be 1 or unset");
  });

  it("startupLine says app=any only with the switch", async () => {
    const withSwitch = await setup({ DEMO_ALLOW_SIDELOAD: "1" });
    expect(startupLine(3001, withSwitch.bank)).toContain("app=any");
    const plain = await setup();
    expect(startupLine(3001, plain.bank)).not.toContain("app=any");
  });
});
