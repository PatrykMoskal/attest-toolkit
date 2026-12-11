import { createHash } from "node:crypto";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import type { AttestServerConfig } from "@attest-toolkit/core";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runRateLimiterContract } from "../../../test-support/rate-limiter-contract.js";
import { require } from "@attest-toolkit/core";
import { attest, createAttestRouter } from "./middleware.js";
import { InMemoryRateLimiter, rateLimitIpKey } from "./rate-limit.js";

beforeEach(() => vi.stubEnv("ATTEST_ALLOW_MOCK", "1"));
afterEach(() => vi.unstubAllEnvs());

runRateLimiterContract("memory", async () => ({
  limiter: new InMemoryRateLimiter(),
  close: async () => {},
}));

const apple = { appIds: ["TEAM.com.example"], allowDevelopmentEnvironment: true };

function build(config: Partial<AttestServerConfig> = {}, rateLimit?: InMemoryRateLimiter) {
  const deps = {
    store: new MemoryAttestStore(),
    config: { mode: "mock", apple, ...config } as AttestServerConfig,
    appleHooks: {
      verifyAttestation: vi.fn().mockResolvedValue({ publicKey: "pk", environment: "development" }),
      verifyAssertion: vi.fn(),
    },
    ...(rateLimit ? { rateLimit } : {}),
  };
  const app = express();
  app.use(createAttestRouter(deps));
  return app;
}

const limits = (o: Partial<{ c: number; r: number; k: number }>) => ({
  rateLimits: {
    challengePerIpPerMinute: o.c ?? 1000,
    registerPerIpPerMinute: o.r ?? 1000,
    registerPerKeyIdPerHour: o.k ?? 1000,
  },
});

describe("InMemoryRateLimiter", () => {
  it("evicts when maxKeys is reached", async () => {
    const l = new InMemoryRateLimiter({ maxKeys: 2 });
    expect(await l.hit("a", 1, 60)).toBe(true);
    expect(await l.hit("b", 1, 60)).toBe(true);
    expect(await l.hit("c", 1, 60)).toBe(true); // evicts "a", the oldest
    expect(await l.hit("b", 1, 60)).toBe(false); // still tracked
    expect(await l.hit("a", 1, 60)).toBe(true); // was evicted: fresh window
  });

  it("evicts expired windows before the oldest live key", async () => {
    vi.useFakeTimers();
    try {
      const l = new InMemoryRateLimiter({ maxKeys: 2 });
      await l.hit("old", 1, 1);
      vi.advanceTimersByTime(500);
      await l.hit("live", 1, 60);
      vi.advanceTimersByTime(600); // "old" expired
      await l.hit("new", 1, 60); // frees "old", keeps "live"
      expect(await l.hit("live", 1, 60)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects an invalid maxKeys", () => {
    expect(() => new InMemoryRateLimiter({ maxKeys: 0 })).toThrow(TypeError);
  });
});

describe("rate limiting in the router", () => {
  it("challenge is limited per IP", async () => {
    const app = build(limits({ c: 2 }));
    expect((await request(app).get("/attest/challenge")).status).toBe(200);
    expect((await request(app).get("/attest/challenge")).status).toBe(200);
    const res = await request(app).get("/attest/challenge");
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: "rate_limited", reasons: [] });
  });

  it("a spoofed X-Forwarded-For does not reset the limit with trustProxy false", async () => {
    const app = build(limits({ c: 1 }));
    expect(
      (await request(app).get("/attest/challenge").set("X-Forwarded-For", "1.1.1.1")).status,
    ).toBe(200);
    expect(
      (await request(app).get("/attest/challenge").set("X-Forwarded-For", "2.2.2.2")).status,
    ).toBe(429);
  });

  it("ignores the app's own `trust proxy` setting: config.trustProxy false still limits a spoofed X-Forwarded-For", async () => {
    const app = build(limits({ c: 1 }));
    app.set("trust proxy", true); // req.ip would now follow X-Forwarded-For
    expect(
      (await request(app).get("/attest/challenge").set("X-Forwarded-For", "1.1.1.1")).status,
    ).toBe(200);
    expect(
      (await request(app).get("/attest/challenge").set("X-Forwarded-For", "2.2.2.2")).status,
    ).toBe(429);
  });

  it("POST /attest: a spoofed X-Forwarded-For does not reset the IP limit (trust proxy true on the app, trustProxy false)", async () => {
    const app = build(limits({ r: 1 }));
    app.set("trust proxy", true);
    const post = (ip: string, keyId: string) =>
      request(app)
        .post("/attest")
        .set("X-Forwarded-For", ip)
        .send({ keyId, attestation: "dGVzdA==", nonce: "n" });
    expect((await post("1.1.1.1", "k1")).status).not.toBe(429);
    const res = await post("2.2.2.2", "k2");
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: "rate_limited", reasons: [] });
  });

  it("a limiter whose hit() rejects gives 503 attest_unavailable (fail closed)", async () => {
    const hit = vi.fn().mockRejectedValue(new Error("redis down"));
    const app = build({}, { hit } as unknown as InMemoryRateLimiter);
    const res = await request(app).get("/attest/challenge");
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
  });

  it("a limiter whose hit() throws synchronously gives 503 attest_unavailable on both routes", async () => {
    const hit = vi.fn().mockImplementation(() => {
      throw new Error("sync boom");
    });
    const app = build({}, { hit } as unknown as InMemoryRateLimiter);
    const c = await request(app).get("/attest/challenge");
    expect(c.status).toBe(503);
    expect(c.body).toEqual({ error: "attest_unavailable", reasons: [] });
    const p = await request(app)
      .post("/attest")
      .send({ keyId: "k1", attestation: "dGVzdA==", nonce: "n" });
    expect(p.status).toBe(503);
    expect(p.body).toEqual({ error: "attest_unavailable", reasons: [] });
  });

  describe("IPv6 keys", () => {
    const getFrom = (app: express.Express, ip: string) =>
      request(app).get("/attest/challenge").set("X-Forwarded-For", ip);

    it("two addresses in one IPv6 /64 share a bucket", async () => {
      const app = build({ trustProxy: true, ...limits({ c: 1 }) });
      expect((await getFrom(app, "2001:db8:1:2::a")).status).toBe(200);
      expect((await getFrom(app, "2001:db8:1:2:ffff::1")).status).toBe(429);
    });

    it("different /64s get different buckets", async () => {
      const app = build({ trustProxy: true, ...limits({ c: 1 }) });
      expect((await getFrom(app, "2001:db8:1:2::1")).status).toBe(200);
      expect((await getFrom(app, "2001:db8:1:3::1")).status).toBe(200);
    });

    it("a compressed and an expanded form give the same key", () => {
      expect(rateLimitIpKey("2001:db8::1")).toBe(
        rateLimitIpKey("2001:0db8:0000:0000:0000:0000:0000:0001"),
      );
      expect(rateLimitIpKey("2001:db8:1:2::a")).toBe("2001:0db8:0001:0002::/64");
      expect(rateLimitIpKey("::1")).toBe("0000:0000:0000:0000::/64");
      expect(rateLimitIpKey("2001:DB8:1:2::a")).toBe("2001:0db8:0001:0002::/64");
    });

    it("an IPv4-mapped address keys as IPv4", () => {
      expect(rateLimitIpKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
      expect(rateLimitIpKey("::ffff:cb00:7107")).toBe("203.0.113.7");
    });

    it("a NAT64 (64:ff9b::/96) address keys as its embedded IPv4", () => {
      expect(rateLimitIpKey("64:ff9b::192.0.2.1")).toBe("192.0.2.1");
      expect(rateLimitIpKey("64:ff9b::c000:201")).toBe("192.0.2.1");
      expect(rateLimitIpKey("64:ff9b::192.0.2.1")).not.toBe(rateLimitIpKey("64:ff9b::192.0.2.2"));
      expect(rateLimitIpKey("64:ff9b:1::1")).toBe("0064:ff9b:0001:0000::/64");
    });

    it("strips a zone id, and returns IPv4 and non-IP input unchanged", () => {
      expect(rateLimitIpKey("fe80::1%eth0")).toBe("fe80:0000:0000:0000::/64");
      expect(rateLimitIpKey("203.0.113.7")).toBe("203.0.113.7");
      expect(rateLimitIpKey("unknown")).toBe("unknown");
      expect(rateLimitIpKey("")).toBe("");
      expect(rateLimitIpKey("%%%")).toBe("%%%");
    });
  });

  it("trustProxy 1 keys by the first untrusted X-Forwarded-For hop", async () => {
    // With trustProxy: 1 only the socket peer is trusted, so the last XFF entry is the client.
    const app = build({ trustProxy: 1, ...limits({ c: 1 }) });
    const get = (xff: string) => request(app).get("/attest/challenge").set("X-Forwarded-For", xff);
    expect((await get("9.9.9.9, 1.1.1.1")).status).toBe(200);
    expect((await get("8.8.8.8, 1.1.1.1")).status).toBe(429); // same client 1.1.1.1
    expect((await get("9.9.9.9, 2.2.2.2")).status).toBe(200); // different client
  });

  it("trustProxy true trusts every hop and keys by the leftmost XFF entry", async () => {
    const app = build({ trustProxy: true, ...limits({ c: 1 }) });
    const get = (xff: string) => request(app).get("/attest/challenge").set("X-Forwarded-For", xff);
    expect((await get("1.1.1.1, 5.5.5.5")).status).toBe(200);
    expect((await get("1.1.1.1, 6.6.6.6")).status).toBe(429);
    expect((await get("2.2.2.2, 5.5.5.5")).status).toBe(200);
  });

  it("POST /attest is limited per IP", async () => {
    const app = build(limits({ r: 1 }));
    const post = (keyId: string) =>
      request(app).post("/attest").send({ keyId, attestation: "dGVzdA==", nonce: "n" });
    expect((await post("k1")).status).not.toBe(429);
    const res = await post("k2");
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: "rate_limited", reasons: [] });
  });

  it("POST /attest is limited per keyId across IPs", async () => {
    const app = build({ trustProxy: true, ...limits({ k: 1 }) });
    const post = (ip: string, keyId: string) =>
      request(app)
        .post("/attest")
        .set("X-Forwarded-For", ip)
        .send({ keyId, attestation: "dGVzdA==", nonce: "n" });
    expect((await post("1.1.1.1", "same")).status).not.toBe(429);
    expect((await post("2.2.2.2", "same")).status).toBe(429);
    expect((await post("3.3.3.3", "other")).status).not.toBe(429);
  });

  it("a malformed POST /attest body still counts against the IP limit", async () => {
    const app = build(limits({ r: 1 }));
    expect((await request(app).post("/attest").send({})).status).toBe(400);
    expect((await request(app).post("/attest").send({})).status).toBe(429);
  });

  it("uses the injected limiter with the key shapes and limits", async () => {
    const hit = vi.fn().mockResolvedValue(true);
    const app = build({}, { hit } as unknown as InMemoryRateLimiter);
    await request(app).get("/attest/challenge");
    await request(app).post("/attest").send({ keyId: "kid", attestation: "x", nonce: "n" });
    const ip = (hit.mock.calls[0]![0] as string).slice("challenge:ip:".length);
    expect(hit).toHaveBeenCalledWith(`challenge:ip:${ip}`, 120, 60);
    expect(hit).toHaveBeenCalledWith(`register:ip:${ip}`, 30, 60);
    expect(hit).toHaveBeenCalledWith(
      `register:key:${createHash("sha256").update("kid").digest("hex")}`,
      10,
      3600,
    );
  });

  it("an unparseable JSON body counts against the IP limit (limiter runs before the parser)", async () => {
    const app = build(limits({ r: 1 }));
    const bad = () =>
      request(app).post("/attest").set("Content-Type", "application/json").send("{not json");
    expect((await bad()).status).toBe(400);
    const res = await bad();
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: "rate_limited", reasons: [] });
  });

  it("an oversize body counts against the IP limit", async () => {
    const app = build(limits({ r: 1 }));
    const big = () =>
      request(app)
        .post("/attest")
        .set("Content-Type", "application/json")
        .send(JSON.stringify({ pad: "x".repeat(70_000) }));
    expect((await big()).status).toBe(413);
    expect((await big()).status).toBe(429);
  });

  it.each([
    ["empty", ""],
    ["oversize", "A".repeat(65)],
    ["non-base64 characters", "bad key!"],
  ])("a %s keyId gives 400 and never reaches the keyId limit", async (_n, keyId) => {
    const hit = vi.fn().mockResolvedValue(true);
    const app = build({}, { hit } as unknown as InMemoryRateLimiter);
    const res = await request(app).post("/attest").send({ keyId, attestation: "x", nonce: "n" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalid_request", reasons: [] });
    expect(hit.mock.calls.filter(([k]) => (k as string).startsWith("register:key:"))).toHaveLength(
      0,
    );
  });

  it("a valid 44-char keyId is counted under a hashed key", async () => {
    const hit = vi.fn().mockResolvedValue(true);
    const app = build({}, { hit } as unknown as InMemoryRateLimiter);
    const keyId = "A".repeat(43) + "=";
    await request(app).post("/attest").send({ keyId, attestation: "x", nonce: "n" });
    expect(hit).toHaveBeenCalledWith(
      `register:key:${createHash("sha256").update(keyId).digest("hex")}`,
      10,
      3600,
    );
  });
});

describe("I9 - verify rate limit and M16 proxy warning", () => {
  const google = { packageName: "com.example", cloudProjectNumber: "1" };
  const tok = Array(5).fill("abc").join(".");

  function buildAndroid(
    config: Record<string, unknown>,
    onError?: (e: unknown, c: unknown) => void,
  ) {
    const store = new MemoryAttestStore();
    const decodeToken = vi.fn().mockRejectedValue(new Error("x"));
    const deps = {
      store,
      config: { mode: "real", google, ...config } as AttestServerConfig,
      googleHooks: { decodeToken },
      ...(onError ? { onError } : {}),
    };
    const app = express();
    app.use(createAttestRouter(deps));
    app.post("/t", ...attest(deps, { policy: require({}).onUnverified("deny") }), (_q, r) =>
      r.json({}),
    );
    return { app, decodeToken, store };
  }
  let lastNonce = "";
  const call = async (app: express.Express) => {
    const c = await request(app).get("/attest/challenge");
    lastNonce = c.body.nonce as string;
    return request(app)
      .post("/t")
      .set("X-Attest-Platform", "android")
      .set("X-Attest-Nonce", c.body.nonce)
      .set("X-Attest-Token", tok)
      .set("Content-Type", "text/plain")
      .send("{}");
  };

  it("protected-route verifier calls are limited per IP when verifyPerIpPerMinute is set", async () => {
    const { app, decodeToken, store } = buildAndroid({ rateLimits: { verifyPerIpPerMinute: 1 } });
    expect((await call(app)).status).toBe(403);
    expect(decodeToken).toHaveBeenCalledTimes(1);
    const res = await call(app);
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: "rate_limited", reasons: [] });
    expect(decodeToken).toHaveBeenCalledTimes(1);
    // The limit runs before the nonce is consumed: the 429 request's nonce is still usable.
    expect(await store.consumeNonce(lastNonce, "assert")).toBe("ok");
  });

  it("is not limited when verifyPerIpPerMinute is unset", async () => {
    const hit = vi.fn().mockResolvedValue(true);
    const store = new MemoryAttestStore();
    const deps = {
      store,
      config: { mode: "real", google } as AttestServerConfig,
      googleHooks: { decodeToken: vi.fn().mockRejectedValue(new Error("x")) },
      rateLimit: { hit },
    };
    const app = express();
    app.use(createAttestRouter(deps));
    app.post("/t", ...attest(deps, { policy: require({}).onUnverified("deny") }), (_q, r) =>
      r.json({}),
    );
    for (let i = 0; i < 3; i++) expect((await call(app)).status).toBe(403);
    const keys = hit.mock.calls.map((c) => c[0] as string);
    expect(keys.some((k) => k.startsWith("challenge:"))).toBe(true);
    expect(keys.some((k) => k.startsWith("verify:"))).toBe(false);
  });

  it("reports once via onError when X-Forwarded-For is present but trustProxy is false", async () => {
    const onError = vi.fn();
    const { app } = buildAndroid({}, onError);
    await request(app).get("/attest/challenge").set("X-Forwarded-For", "1.1.1.1");
    await request(app).get("/attest/challenge").set("X-Forwarded-For", "2.2.2.2");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[1]).toMatchObject({ cause: "trust_proxy_unset" });
  });

  it("also reports when trustProxy is 0", async () => {
    const onError = vi.fn();
    await request(buildAndroid({ trustProxy: 0 }, onError).app)
      .get("/attest/challenge")
      .set("X-Forwarded-For", "1.1.1.1");
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("does not report when trustProxy is set or the header is absent", async () => {
    const a = vi.fn();
    await request(buildAndroid({ trustProxy: true }, a).app)
      .get("/attest/challenge")
      .set("X-Forwarded-For", "1.1.1.1");
    const b = vi.fn();
    await request(buildAndroid({}, b).app).get("/attest/challenge");
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
  });
});
