import type { Redis } from "ioredis";
import { describe, expect, it, vi } from "vitest";
import { RATE_HIT_SCRIPT } from "./lua.js";
import { RedisRateLimiter } from "./rate-limit.js";

function fakeRedis() {
  const defineCommand = vi.fn();
  const attestRateHit = vi.fn();
  return {
    redis: { defineCommand, attestRateHit } as unknown as Redis,
    defineCommand,
    attestRateHit,
  };
}

describe("RedisRateLimiter", () => {
  it("rejects a prefix without a trailing colon", () => {
    expect(() => new RedisRateLimiter(fakeRedis().redis, { prefix: "x" })).toThrow(TypeError);
  });

  it("defines one script and builds prefixed rl: keys", async () => {
    const f = fakeRedis();
    f.attestRateHit.mockResolvedValue(1);
    const l = new RedisRateLimiter(f.redis, { prefix: "p:" });
    expect(f.defineCommand).toHaveBeenCalledWith(
      "attestRateHit",
      expect.objectContaining({ numberOfKeys: 1 }),
    );
    expect(await l.hit("challenge:ip:1.2.3.4", 5, 60)).toBe(true);
    expect(f.attestRateHit).toHaveBeenCalledWith("p:rl:challenge:ip:1.2.3.4", "5", "60");
  });

  it("builds the verify:ip rate-limit key", async () => {
    const f = fakeRedis();
    f.attestRateHit.mockResolvedValue(1);
    const l = new RedisRateLimiter(f.redis, { prefix: "p:" });
    await l.hit("verify:ip:1.2.3.4", 5, 60);
    expect(f.attestRateHit).toHaveBeenCalledWith("p:rl:verify:ip:1.2.3.4", "5", "60");
  });

  it("no key contains a hash tag", async () => {
    const f = fakeRedis();
    f.attestRateHit.mockResolvedValue(1);
    await new RedisRateLimiter(f.redis, { prefix: "p:" }).hit("k", 1, 60);
    expect(String(f.attestRateHit.mock.calls[0]?.[0])).not.toMatch(/[{}]/);
  });

  it("builds the verify:ip rate-limit key", async () => {
    const f = fakeRedis();
    f.attestRateHit.mockResolvedValue(1);
    const l = new RedisRateLimiter(f.redis, { prefix: "p:" });
    await l.hit("verify:ip:1.2.3.4", 5, 60);
    expect(f.attestRateHit).toHaveBeenCalledWith("p:rl:verify:ip:1.2.3.4", "5", "60");
  });

  it("no key contains a hash tag", async () => {
    const f = fakeRedis();
    f.attestRateHit.mockResolvedValue(1);
    await new RedisRateLimiter(f.redis, { prefix: "p:" }).hit("k", 1, 60);
    expect(String(f.attestRateHit.mock.calls[0]?.[0])).not.toMatch(/[{}]/);
  });

  it("maps a 0 script result to refused and propagates Redis errors", async () => {
    const f = fakeRedis();
    const l = new RedisRateLimiter(f.redis);
    f.attestRateHit.mockResolvedValueOnce(0);
    expect(await l.hit("k", 1, 60)).toBe(false);
    f.attestRateHit.mockRejectedValueOnce(new Error("down"));
    await expect(l.hit("k", 1, 60)).rejects.toThrow("down");
  });

  it("rejects non-positive integer limit or window", async () => {
    const l = new RedisRateLimiter(fakeRedis().redis);
    await expect(l.hit("k", 0, 60)).rejects.toThrow(TypeError);
    await expect(l.hit("k", 1, 1.5)).rejects.toThrow(TypeError);
  });

  it("the script avoids EXPIRE options (works on Redis before 7.0)", () => {
    expect(RATE_HIT_SCRIPT).not.toMatch(/"NX"|"XX"|"GT"|"LT"/);
    expect(RATE_HIT_SCRIPT).toContain('redis.call("INCR", KEYS[1])');
  });

  it("the script sets the expiry only when the key has none (TTL < 0)", () => {
    expect(RATE_HIT_SCRIPT).toContain('redis.call("TTL", KEYS[1]) < 0');
    expect(RATE_HIT_SCRIPT).toContain('redis.call("EXPIRE", KEYS[1], tonumber(ARGV[2]))');
    expect(RATE_HIT_SCRIPT.indexOf("INCR")).toBeLessThan(RATE_HIT_SCRIPT.indexOf('"TTL"'));
  });
});
