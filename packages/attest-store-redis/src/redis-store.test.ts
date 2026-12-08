import type { Redis } from "ioredis";
import { describe, expect, it, vi } from "vitest";
import { RedisAttestStore } from "./redis-store.js";
import {
  ADVANCE_COUNTER_SCRIPT,
  CONSUME_NONCE_SCRIPT,
  SAVE_KEY_SCRIPT,
} from "./lua.js";

describe("lua scripts", () => {
  it("consume checks purpose before use", () => {
    expect(CONSUME_NONCE_SCRIPT).toContain('HGET", key, "purpose"');
    expect(CONSUME_NONCE_SCRIPT.indexOf("purpose")).toBeLessThan(
      CONSUME_NONCE_SCRIPT.indexOf('HSET", key, "used"'),
    );
  });

  it("saveKey never overwrites", () => {
    expect(SAVE_KEY_SCRIPT).toContain('"EXISTS", key) == 1');
  });

  it("advanceCounter keeps the max", () => {
    expect(ADVANCE_COUNTER_SCRIPT).toContain("if next > current");
  });
});

describe("RedisAttestStore script cache (review M5)", () => {
  it("recovers when Redis lost the script cache (NOSCRIPT after a restart)", async () => {
    let cacheHasScript = true;
    const fake = {
      script: vi.fn(async () => "sha1"),
      evalsha: vi.fn(async () => {
        if (!cacheHasScript) {
          throw new Error("NOSCRIPT No matching script. Please use EVAL.");
        }
        return 1;
      }),
      eval: vi.fn(async () => {
        cacheHasScript = true;
        return 1;
      }),
    };
    const store = new RedisAttestStore(fake as unknown as Redis);
    expect(await store.advanceCounter("k", 1)).toBe(true);
    cacheHasScript = false; // Redis restarted or SCRIPT FLUSH
    expect(await store.advanceCounter("k", 2)).toBe(true);
    expect(fake.eval).toHaveBeenCalledTimes(1);
  });

  it("does not hide other Redis errors", async () => {
    const fake = {
      script: vi.fn(async () => "sha1"),
      evalsha: vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
      eval: vi.fn(),
    };
    const store = new RedisAttestStore(fake as unknown as Redis);
    await expect(store.advanceCounter("k", 1)).rejects.toThrow("ECONNREFUSED");
    expect(fake.eval).not.toHaveBeenCalled();
  });
});
