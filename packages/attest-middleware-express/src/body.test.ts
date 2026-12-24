import http from "node:http";
import { gzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import { require, type AttestServerConfig, type Verdict } from "@attest-toolkit/core";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attestRawBodyVerify, rawBodyCapture } from "./body.js";
import { attest, createAttestRouter } from "./middleware.js";

beforeEach(() => vi.stubEnv("ATTEST_ALLOW_MOCK", "1"));
afterEach(() => vi.unstubAllEnvs());

const apple = { appIds: ["TEAM.com.example"] };
const goodVerdict: Verdict = {
  trusted: true,
  platform: "ios",
  app: "genuine",
  device: "strong",
  risk: "low",
  reasons: [],
  raw: {},
};
const denyPolicy = require({ app: "genuine" }).onUnverified("deny").onFail("deny");
const allowUnverified = require({ app: "genuine" }).onUnverified("allow").onFail("deny");

const stubAppleHooks = { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() };

function mockDeps(store = new MemoryAttestStore(), config: Partial<AttestServerConfig> = {}) {
  return { store, config: { mode: "mock" as const, apple, ...config }, appleHooks: stubAppleHooks };
}

type Handler = ReturnType<typeof vi.fn>;

function app(
  o: {
    globalJson?: "plain" | "verify";
    policy?: typeof denyPolicy;
    afterParser?: boolean;
    bodyTimeoutMs?: number;
    bodyLimitBytes?: number;
    deps?: ReturnType<typeof mockDeps>;
  } = {},
) {
  const deps = o.deps ?? mockDeps();
  const handler: Handler = vi.fn((req: express.Request, res: express.Response) => {
    res.json({ body: req.body ?? null });
  });
  const a = express();
  if (o.globalJson === "plain") a.use(express.json());
  if (o.globalJson === "verify") a.use(express.json({ verify: attestRawBodyVerify }));
  a.use(createAttestRouter(deps));
  const chain = attest(deps, {
    policy: o.policy ?? denyPolicy,
    ...(o.bodyTimeoutMs !== undefined ? { bodyTimeoutMs: o.bodyTimeoutMs } : {}),
    ...(o.bodyLimitBytes !== undefined ? { bodyLimitBytes: o.bodyLimitBytes } : {}),
  });
  if (o.afterParser) {
    a.post("/transfer", ...chain, express.json(), handler);
  } else {
    a.post("/transfer", ...chain, handler);
  }
  a.get("/balance", ...chain, handler);
  return { app: a, handler, deps };
}

async function nonce(a: express.Express) {
  return (await request(a).get("/attest/challenge")).body.nonce as string;
}

function proven(a: express.Express, n: string) {
  return request(a)
    .post("/transfer")
    .set("X-Attest-Platform", "ios")
    .set("X-Attest-Nonce", n)
    .set("X-Attest-Mock-Verdict", JSON.stringify(goodVerdict));
}

async function listen(a: express.Express) {
  const server = http.createServer(a);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { server, port };
}

describe("S11 — body contract (K6, K7)", () => {
  it("a parser after attest() gives 200 and a populated req.body", async () => {
    const { app: a, handler } = app({ afterParser: true });
    const res = await proven(a, await nonce(a)).send({ amount: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ body: { amount: 1 } });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("a global parser with attestRawBodyVerify gives 200", async () => {
    const { app: a } = app({ globalJson: "verify" });
    const res = await proven(a, await nonce(a)).send({ amount: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ body: { amount: 1 } });
  });

  it("a global parser without the helper + unverified client + onUnverified('allow') gives 200", async () => {
    const { app: a } = app({ globalJson: "plain", policy: allowUnverified });
    const res = await request(a).post("/transfer").send({ amount: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ body: { amount: 1 } });
  });

  it("a global parser without the helper + proof still denies with HASH_MISMATCH", async () => {
    const { app: a, handler } = app({ globalJson: "plain" });
    const res = await proven(a, await nonce(a))
      .timeout(2000)
      .send({ amount: 1 });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["HASH_MISMATCH"] });
    expect(handler).not.toHaveBeenCalled();
  });

  it("Content-Encoding: gzip gives 415 unsupported_media_type", async () => {
    const { app: a, handler } = app();
    const res = await proven(a, await nonce(a))
      .set("Content-Encoding", "gzip")
      .send("{}");
    expect(res.status).toBe(415);
    expect(res.body).toEqual({ error: "unsupported_media_type", reasons: [] });
    expect(handler).not.toHaveBeenCalled();
  });

  it("gzip behind a global parser with attestRawBodyVerify still gives 415 (review M1)", async () => {
    const { app: a, handler } = app({ globalJson: "verify" });
    const n = await nonce(a);
    const { server, port } = await listen(a);
    try {
      const gz = gzipSync('{"a":1}');
      const result = await new Promise<{ status?: number; body: string }>((resolve, reject) => {
        const req = http.request(
          {
            host: "127.0.0.1",
            port,
            method: "POST",
            path: "/transfer",
            headers: {
              "X-Attest-Platform": "ios",
              "X-Attest-Nonce": n,
              "X-Attest-Mock-Verdict": JSON.stringify(goodVerdict),
              "Content-Type": "application/json",
              "Content-Encoding": "gzip",
              "Content-Length": String(gz.length),
            },
          },
          (res) => {
            let body = "";
            res.on("data", (c) => (body += c));
            res.on("end", () => resolve({ status: res.statusCode, body }));
          },
        );
        req.on("error", reject);
        req.end(gz);
      });
      expect(JSON.parse(result.body)).toEqual({ error: "unsupported_media_type", reasons: [] });
      expect(result.status).toBe(415);
      expect(handler).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it("Content-Encoding: identity is accepted", async () => {
    const { app: a } = app();
    const res = await proven(a, await nonce(a))
      .set("Content-Encoding", " Identity ")
      .set("Content-Type", "application/json")
      .send('{"a":1}');
    expect(res.status).toBe(200);
  });

  it("returns 413 when the body exceeds bodyLimitBytes", async () => {
    const { app: a, handler } = app({ bodyLimitBytes: 16 });
    const res = await request(a)
      .post("/transfer")
      .timeout(2000)
      .set("X-Attest-Platform", "ios")
      .set("Content-Type", "text/plain")
      .send("x".repeat(64));
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: "payload_too_large", reasons: [] });
    expect(handler).not.toHaveBeenCalled();
  });

  it("a 200 KB chunked body: the client receives 413", async () => {
    const { app: a, handler } = app();
    const { server, port } = await listen(a);
    try {
      const result = await new Promise<{ status?: number; body: string; error?: string }>(
        (resolve) => {
          const req = http.request({
            host: "127.0.0.1",
            port,
            method: "POST",
            path: "/transfer",
            headers: {
              "X-Attest-Platform": "ios",
              "Content-Type": "application/octet-stream",
              "Transfer-Encoding": "chunked",
            },
          });
          req.on("response", (res) => {
            let body = "";
            res.on("data", (c) => (body += c));
            res.on("end", () => resolve({ status: res.statusCode, body }));
          });
          req.on("error", (e: NodeJS.ErrnoException) => resolve({ body: "", error: e.code }));
          const chunk = Buffer.alloc(16 * 1024, 120);
          for (let i = 0; i < 13; i++) req.write(chunk);
          req.end();
        },
      );
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(413);
      expect(JSON.parse(result.body)).toEqual({ error: "payload_too_large", reasons: [] });
      expect(handler).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it("an unverified request is not captured (stream left for the handler's parser)", async () => {
    const { app: a } = app({ afterParser: true, policy: allowUnverified });
    const res = await request(a).post("/transfer").send({ amount: 2 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ body: { amount: 2 } });
  });

  it("application/json; charset=utf-8 after allow gives a parsed req.body", async () => {
    const { app: a } = app();
    const res = await proven(a, await nonce(a))
      .set("Content-Type", "application/json; charset=utf-8")
      .send('{"amount":3}');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ body: { amount: 3 } });
  });

  it("an empty JSON body after allow gives req.body {}", async () => {
    const { app: a } = app();
    const res = await proven(a, await nonce(a))
      .set("Content-Type", "application/json")
      .send("");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ body: {} });
  });

  it("a non-JSON body after allow leaves req.body untouched", async () => {
    const { app: a } = app();
    const res = await proven(a, await nonce(a))
      .set("Content-Type", "text/plain")
      .send("hi");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ body: null });
  });

  it("invalid JSON after allow gives 400 invalid_request and the handler does not run", async () => {
    const { app: a, handler } = app();
    const res = await proven(a, await nonce(a))
      .set("Content-Type", "application/json")
      .send("{nope");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalid_request", reasons: [] });
    expect(handler).not.toHaveBeenCalled();
  });

  it.each(["null", "1", '"s"'])(
    "JSON primitive %s after allow gives 400 invalid_request",
    async (raw) => {
      const { app: a, handler } = app();
      const res = await proven(a, await nonce(a))
        .set("Content-Type", "application/json")
        .send(raw);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "invalid_request", reasons: [] });
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it("a client abort mid-upload does not call onError", async () => {
    const onError = vi.fn();
    const a = express();
    a.post(
      "/up",
      rawBodyCapture({ limitBytes: 1000, timeoutMs: 5000, onError, skipCapture: () => false }),
      (_req, res) => {
        res.end();
      },
    );
    const { server, port } = await listen(a);
    try {
      await new Promise<void>((resolve) => {
        const req = http.request({
          host: "127.0.0.1",
          port,
          method: "POST",
          path: "/up",
          headers: { "Content-Length": "100" },
        });
        req.on("error", () => {});
        req.write("partial", () => {
          setTimeout(() => {
            req.destroy();
            setTimeout(resolve, 200);
          }, 50);
        });
      });
      expect(onError).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it("bodyTimeoutMs: 0 throws at construction", () => {
    expect(() => rawBodyCapture({ limitBytes: 1, timeoutMs: 0 })).toThrow(/timeoutMs/);
  });

  it("handles a bodyless GET protected route", async () => {
    const { app: a } = app();
    const res = await request(a)
      .get("/balance")
      .timeout(2000)
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", await nonce(a))
      .set("X-Attest-Mock-Verdict", JSON.stringify(goodVerdict));
    expect(res.status).toBe(200);
  });

  it("a body that never ends gives 408 within bodyTimeoutMs", async () => {
    const { app: a, handler } = app({ bodyTimeoutMs: 100 });
    const { server, port } = await listen(a);
    try {
      const started = Date.now();
      const result = await new Promise<{ status?: number; body: string }>((resolve) => {
        const req = http.request({
          host: "127.0.0.1",
          port,
          method: "POST",
          path: "/transfer",
          headers: { "X-Attest-Platform": "ios", "Content-Length": "100" },
        });
        req.on("response", (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ status: res.statusCode, body }));
        });
        req.on("error", () => {});
        req.write("partial");
      });
      expect(result.status).toBe(408);
      expect(JSON.parse(result.body)).toEqual({ error: "request_timeout", reasons: [] });
      expect(Date.now() - started).toBeLessThan(2000);
      expect(handler).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it("a client abort mid-upload does not call the handler", async () => {
    const onError = vi.fn();
    const deps = { ...mockDeps(), onError };
    const { app: a, handler } = app({ deps });
    const { server, port } = await listen(a);
    try {
      await new Promise<void>((resolve) => {
        const req = http.request({
          host: "127.0.0.1",
          port,
          method: "POST",
          path: "/transfer",
          headers: { "X-Attest-Platform": "ios", "Content-Length": "1000" },
        });
        req.on("error", () => resolve());
        req.on("close", () => resolve());
        req.write("first chunk", () => setTimeout(() => req.destroy(), 20));
      });
      await new Promise((r) => setTimeout(r, 50));
      expect(handler).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it("rawBodyCapture rejects an invalid limitBytes or timeoutMs at construction", () => {
    expect(() => rawBodyCapture({ limitBytes: Number.NaN, timeoutMs: 1 })).toThrow(TypeError);
    expect(() => rawBodyCapture({ limitBytes: -1, timeoutMs: 1 })).toThrow(TypeError);
    expect(() => rawBodyCapture({ limitBytes: 1, timeoutMs: -1 })).toThrow(TypeError);
  });

  it("POST /attest works without an app-level JSON parser", async () => {
    const store = new MemoryAttestStore();
    const a = express();
    a.use(createAttestRouter(mockDeps(store)));
    await store.putNonce("n1", 300, "attest");
    stubAppleHooks.verifyAttestation.mockResolvedValue({
      publicKey: "pk",
      environment: "production",
    });
    const res = await request(a)
      .post("/attest")
      .send({ keyId: "kid", attestation: "dGVzdA==", nonce: "n1" });
    expect(res.status).toBe(204);
  });

  it("POST /attest works behind a global express.json()", async () => {
    const store = new MemoryAttestStore();
    const a = express();
    a.use(express.json());
    a.use(createAttestRouter(mockDeps(store)));
    await store.putNonce("n1", 300, "attest");
    stubAppleHooks.verifyAttestation.mockResolvedValue({
      publicKey: "pk",
      environment: "production",
    });
    const res = await request(a)
      .post("/attest")
      .send({ keyId: "kid", attestation: "dGVzdA==", nonce: "n1" });
    expect(res.status).toBe(204);
  });
});

describe("S11 — unknown or unconfigured platforms", () => {
  beforeEach(() => vi.resetModules());

  it("an unknown platform reports verifier_not_configured once", async () => {
    const m = await import("./middleware.js");
    const onError = vi.fn();
    const deps = { ...mockDeps(), onError };
    const a = express();
    a.use(m.createAttestRouter(deps));
    a.post("/transfer", ...m.attest(deps, { policy: allowUnverified }), (_req, res) => {
      res.json({ ok: true });
    });
    for (let i = 0; i < 2; i++) {
      const n = (await request(a).get("/attest/challenge")).body.nonce;
      const res = await request(a)
        .post("/transfer")
        .set("X-Attest-Platform", "windows")
        .set("X-Attest-Nonce", n)
        .set("X-Attest-Mock-Verdict", JSON.stringify(goodVerdict))
        .send("{}");
      // Routed to onUnverified(allow); the mock verdict is ignored.
      expect(res.status).toBe(200);
    }
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]![1]).toEqual({
      stage: "verify",
      cause: "verifier_not_configured",
    });
    expect(String(onError.mock.calls[0]![0])).toMatch(/verifier_not_configured: windows/);
  });

  it("each deps object is told once", async () => {
    const m = await import("./middleware.js");
    for (const onError of [vi.fn(), vi.fn()]) {
      const deps = { ...mockDeps(), onError };
      const a = express();
      a.use(m.createAttestRouter(deps));
      a.post("/transfer", ...m.attest(deps, { policy: allowUnverified }), (_req, res) => {
        res.json({ ok: true });
      });
      for (let i = 0; i < 2; i++) {
        await request(a).post("/transfer").set("X-Attest-Platform", "windows").send("{}");
      }
      expect(onError).toHaveBeenCalledTimes(1);
    }
  });

  it.each(["android", "windows"])(
    "%s on an iOS-only server behind a plain global parser routes to onUnverified (review I1)",
    async (platform) => {
      const m = await import("./middleware.js");
      const onError = vi.fn();
      const deps = {
        store: new MemoryAttestStore(),
        config: { mode: "real" as const, apple },
        appleHooks: stubAppleHooks,
        onError,
      };
      const a = express();
      a.use(express.json());
      a.use(m.createAttestRouter(deps));
      a.post("/transfer", ...m.attest(deps, { policy: allowUnverified }), (req, res) => {
        res.json({ body: req.body });
      });
      for (const nonceHeader of ["stale-nonce", undefined]) {
        const r = request(a).post("/transfer").set("X-Attest-Platform", platform);
        if (nonceHeader) r.set("X-Attest-Nonce", nonceHeader);
        const res = await r.send({ amount: 1 });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ body: { amount: 1 } });
      }
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]![1]).toEqual({
        stage: "verify",
        cause: "verifier_not_configured",
      });
    },
  );

  it("ios without an Apple verifier in real mode reports once and routes to onUnverified", async () => {
    const m = await import("./middleware.js");
    const onError = vi.fn();
    const deps = {
      store: new MemoryAttestStore(),
      config: { mode: "real" as const, google: { packageName: "com.b", cloudProjectNumber: "1" } },
      googleHooks: { decodeToken: vi.fn() },
      onError,
    };
    const a = express();
    a.use(m.createAttestRouter(deps));
    a.post("/transfer", ...m.attest(deps, { policy: denyPolicy }), (_req, res) => {
      res.json({ ok: true });
    });
    const n = (await request(a).get("/attest/challenge")).body.nonce;
    const res = await request(a)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", n)
      .send("{}");
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["UNSUPPORTED_DEVICE"] });
    expect(onError).toHaveBeenCalledWith(expect.any(Error), {
      stage: "verify",
      cause: "verifier_not_configured",
    });
  });
});
