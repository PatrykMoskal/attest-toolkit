import type { Redis } from "ioredis";
import { describe, expect, it, vi } from "vitest";
import { RedisAttestStore } from "./redis-store.js";
import { ADVANCE_COUNTER_SCRIPT, CONSUME_NONCE_SCRIPT, SAVE_KEY_SCRIPT } from "./lua.js";

type Fn = ReturnType<typeof vi.fn>;
interface Fake {
  defineCommand: Fn;
  multi: Fn;
  hgetall: Fn;
  del: Fn;
  attestConsume: Fn;
  attestSaveKey: Fn;
  attestAdvance: Fn;
}

function makeFake(
  execResult: unknown = [
    [null, 1],
    [null, 1],
  ],
): {
  fake: Fake;
  chain: {
    hset: ReturnType<typeof vi.fn>;
    expire: ReturnType<typeof vi.fn>;
    exec: ReturnType<typeof vi.fn>;
  };
} {
  const chain = {
    hset: vi.fn(() => chain),
    expire: vi.fn(() => chain),
    exec: vi.fn(async () => execResult),
  };
  const fake = {
    defineCommand: vi.fn(),
    multi: vi.fn(() => chain),
    hgetall: vi.fn(async () => ({})),
    del: vi.fn(async () => 1),
    attestConsume: vi.fn(async () => "ok"),
    attestSaveKey: vi.fn(async () => 1),
    attestAdvance: vi.fn(async () => 1),
  };
  return { fake, chain };
}

const asRedis = (f: unknown): Redis => f as Redis;

describe("lua scripts", () => {
  it("consume checks purpose before use", () => {
    expect(CONSUME_NONCE_SCRIPT).toContain('HGET", key, "purpose"');
    expect(CONSUME_NONCE_SCRIPT.indexOf("purpose")).toBeLessThan(
      CONSUME_NONCE_SCRIPT.indexOf('HSET", key, "used"'),
    );
  });

  it("consume treats a missing expiry (-1) and a passed logical expiry as expired", () => {
    expect(CONSUME_NONCE_SCRIPT).toContain('"PTTL", key');
    expect(CONSUME_NONCE_SCRIPT).toContain("pttl < 0");
    expect(CONSUME_NONCE_SCRIPT).toContain("pttl <= ");
  });

  it("saveKey never overwrites", () => {
    expect(SAVE_KEY_SCRIPT).toContain('"EXISTS", key) == 1');
  });

  it("saveKey applies the optional key expiry", () => {
    expect(SAVE_KEY_SCRIPT).toContain('"EXPIRE", key');
  });

  it("advanceCounter keeps the max", () => {
    expect(ADVANCE_COUNTER_SCRIPT).toContain("if next > current");
  });
});

describe("lua consume logic (small interpreter of the decision table)", () => {
  // Mirrors CONSUME_NONCE_SCRIPT branch by branch; the script text tests above
  // pin the same branches. The real script runs in the CI redis job.
  type S = { exists: boolean; purpose: string; used: string; ttlSec: number; pttl: number };
  const run = (s: S, purpose: string): string => {
    if (!s.exists) return "unknown";
    if (s.purpose !== purpose) return "unknown";
    if (s.used === "1") return "reused";
    if (s.pttl < 0 || s.pttl <= s.ttlSec * 1000) return "expired";
    return "ok";
  };
  const base: S = { exists: true, purpose: "assert", used: "0", ttlSec: 10, pttl: 15_000 };
  it("live nonce is ok", () => expect(run(base, "assert")).toBe("ok"));
  it("-1 TTL is expired", () => expect(run({ ...base, pttl: -1 }, "assert")).toBe("expired"));
  it("tombstone window (remaining <= ttl) is expired", () =>
    expect(run({ ...base, pttl: 10_000 }, "assert")).toBe("expired"));
  it("gone key is unknown", () =>
    expect(run({ ...base, exists: false }, "assert")).toBe("unknown"));
});

describe("RedisAttestStore", () => {
  it("registers the three scripts with defineCommand", () => {
    const { fake } = makeFake();
    new RedisAttestStore(asRedis(fake));
    const calls = fake.defineCommand.mock.calls as [
      string,
      { numberOfKeys: number; lua: string },
    ][];
    const byName = Object.fromEntries(calls.map(([n, d]) => [n, d]));
    expect(byName.attestConsume).toEqual({ numberOfKeys: 1, lua: CONSUME_NONCE_SCRIPT });
    expect(byName.attestSaveKey).toEqual({ numberOfKeys: 1, lua: SAVE_KEY_SCRIPT });
    expect(byName.attestAdvance).toEqual({ numberOfKeys: 1, lua: ADVANCE_COUNTER_SCRIPT });
  });

  it("does not use evalsha or script LOAD", async () => {
    const { fake } = makeFake();
    const store = new RedisAttestStore(asRedis(fake));
    await store.consumeNonce("n", "assert");
    expect(fake.attestConsume).toHaveBeenCalledWith("attest:nonce:n", "assert");
  });

  it("throws when an exec() command result is an error", async () => {
    const { fake } = makeFake([
      [new Error("OOM command not allowed"), null],
      [null, 1],
    ]);
    const store = new RedisAttestStore(asRedis(fake));
    await expect(store.putNonce("n", 60, "assert")).rejects.toThrow(/OOM/);
  });

  it("throws when exec() returns null (aborted transaction)", async () => {
    const { fake } = makeFake(null);
    const store = new RedisAttestStore(asRedis(fake));
    await expect(store.putNonce("n", 60, "assert")).rejects.toThrow(/aborted/);
  });

  it("putNonce keeps the key for 2 x ttl and records the ttl", async () => {
    const { fake, chain } = makeFake();
    const store = new RedisAttestStore(asRedis(fake));
    await store.putNonce("n", 60, "attest");
    expect(chain.hset).toHaveBeenCalledWith("attest:nonce:n", {
      used: "0",
      purpose: "attest",
      ttl: "60",
    });
    expect(chain.expire).toHaveBeenCalledWith("attest:nonce:n", 120);
  });

  it("putNonce rejects a ttl that is not a positive integer", async () => {
    const { fake } = makeFake();
    const store = new RedisAttestStore(asRedis(fake));
    for (const ttl of [0, -1, 1.5, Number.NaN]) {
      await expect(store.putNonce("n", ttl, "assert")).rejects.toThrow(TypeError);
    }
  });

  it("keyTtlSec sets an expiry on saveKey", async () => {
    const { fake } = makeFake();
    const store = new RedisAttestStore(asRedis(fake), { keyTtlSec: 3600 });
    await store.saveKey("k", {
      publicKey: "pk",
      counter: 1,
      environment: "production",
      createdAt: 5,
    });
    const args = fake.attestSaveKey.mock.calls[0] as string[];
    expect(args[0]).toBe("attest:key:k");
    expect(args[1]).toBe("3600");
  });

  it("saveKey passes 0 (no expiry) when keyTtlSec is not set", async () => {
    const { fake } = makeFake();
    const store = new RedisAttestStore(asRedis(fake));
    await store.saveKey("k", {
      publicKey: "pk",
      counter: 1,
      environment: "production",
      createdAt: 5,
    });
    expect((fake.attestSaveKey.mock.calls[0] as string[])[1]).toBe("0");
  });

  it("rejects a prefix option without a trailing colon", () => {
    const { fake } = makeFake();
    expect(() => new RedisAttestStore(asRedis(fake), { prefix: "attest" })).toThrow(TypeError);
  });

  it("rejects an invalid keyTtlSec", () => {
    const { fake } = makeFake();
    expect(() => new RedisAttestStore(asRedis(fake), { keyTtlSec: 0 })).toThrow(TypeError);
  });

  it("uses a custom prefix", async () => {
    const { fake } = makeFake();
    const store = new RedisAttestStore(asRedis(fake), { prefix: "app:" });
    await store.deleteKey("k");
    expect(fake.del).toHaveBeenCalledWith("app:key:k");
  });

  it("getKey maps a hash to a record and returns null when missing", async () => {
    const { fake } = makeFake();
    const store = new RedisAttestStore(asRedis(fake));
    expect(await store.getKey("k")).toBeNull();
    fake.hgetall.mockResolvedValueOnce({
      publicKey: "pk",
      counter: "3",
      environment: "development",
      createdAt: "9",
      validationCategory: "2",
    });
    expect(await store.getKey("k")).toEqual({
      publicKey: "pk",
      counter: 3,
      environment: "development",
      createdAt: 9,
      validationCategory: 2,
    });
  });

  // A guess of "production" would let a development key pass a production config.
  it.each([undefined, "", "staging"])(
    "getKey returns null for environment %s",
    async (environment) => {
      const { fake } = makeFake();
      const store = new RedisAttestStore(asRedis(fake));
      fake.hgetall.mockResolvedValueOnce({
        publicKey: "pk",
        counter: "3",
        createdAt: "9",
        ...(environment === undefined ? {} : { environment }),
      });
      expect(await store.getKey("k")).toBeNull();
    },
  );

  // NaN would switch off the counter regression check.
  it.each([undefined, "", "abc", "-1", "1.5"])(
    "getKey returns null for counter %s",
    async (counter) => {
      const { fake } = makeFake();
      const store = new RedisAttestStore(asRedis(fake));
      fake.hgetall.mockResolvedValueOnce({
        publicKey: "pk",
        environment: "production",
        createdAt: "9",
        ...(counter === undefined ? {} : { counter }),
      });
      expect(await store.getKey("k")).toBeNull();
    },
  );

  it("accepts string replies (ioredis stringNumbers)", async () => {
    const { fake } = makeFake();
    const store = new RedisAttestStore(asRedis(fake));
    fake.attestSaveKey.mockResolvedValueOnce("1");
    fake.attestAdvance.mockResolvedValueOnce("1");
    const record = {
      publicKey: "pk",
      counter: 0,
      environment: "production",
      createdAt: 1,
    } as const;
    expect(await store.saveKey("k", record)).toBe(true);
    expect(await store.advanceCounter("k", 1)).toBe(true);
  });

  it("advanceCounter reports script result", async () => {
    const { fake } = makeFake();
    const store = new RedisAttestStore(asRedis(fake), { keyTtlSec: 10 });
    expect(await store.advanceCounter("k", 7)).toBe(true);
    expect(fake.attestAdvance).toHaveBeenCalledWith("attest:key:k", "7", "10");
    fake.attestAdvance.mockResolvedValueOnce(0);
    expect(await store.advanceCounter("k", 8)).toBe(false);
  });

  it("no key contains a hash tag", async () => {
    const { fake } = makeFake();
    const store = new RedisAttestStore(asRedis(fake), { prefix: "app:" });
    await store.deleteKey("k");
    await store.advanceCounter("k", 1);
    await store.consumeNonce("n", "assert");
    const keys = [
      fake.del.mock.calls[0]?.[0],
      fake.attestAdvance.mock.calls[0]?.[0],
      fake.attestConsume.mock.calls[0]?.[0],
    ];
    expect(keys).toEqual(["app:key:k", "app:key:k", "app:nonce:n"]);
    for (const k of keys) expect(String(k)).not.toMatch(/[{}]/);
  });
});
