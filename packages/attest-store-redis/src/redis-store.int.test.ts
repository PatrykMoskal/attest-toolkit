import type { AttestKeyRecord } from "attest-core";
import { Redis } from "ioredis";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { RedisAttestStore } from "./redis-store.js";

// Needs a live Redis: REDIS_URL=redis://localhost:6379. M3 runs this in CI.
const url = process.env.REDIS_URL;

const rec: AttestKeyRecord = {
  publicKey: "pk",
  counter: 4,
  environment: "production",
  createdAt: 1_700_000_000_000,
};

describe.skipIf(!url)("RedisAttestStore (integration)", () => {
  const redis = url ? new Redis(url) : (undefined as unknown as Redis);
  let store: RedisAttestStore;

  beforeEach(() => {
    store = new RedisAttestStore(redis, `attest-test:${Date.now()}:${Math.random()}:`);
  });
  afterAll(async () => {
    await redis?.quit();
  });

  it("a nonce only works for its purpose, and a mismatch does not burn it", async () => {
    await store.putNonce("n", 60, "attest");
    expect(await store.consumeNonce("n", "assert")).toBe("unknown");
    expect(await store.consumeNonce("n", "attest")).toBe("ok");
    expect(await store.consumeNonce("n", "attest")).toBe("reused");
  });

  it("saveKey does not overwrite", async () => {
    expect(await store.saveKey("k", rec)).toBe(true);
    expect(await store.saveKey("k", { ...rec, publicKey: "other" })).toBe(false);
    expect((await store.getKey("k"))?.publicKey).toBe("pk");
  });

  it("getKey returns the full record", async () => {
    await store.saveKey("k", { ...rec, environment: "development", validationCategory: 2 });
    expect(await store.getKey("k")).toEqual({
      ...rec,
      environment: "development",
      validationCategory: 2,
    });
  });

  it("advanceCounter keeps the max in any order", async () => {
    await store.saveKey("k", rec);
    expect(await store.advanceCounter("k", 6)).toBe(true);
    expect(await store.advanceCounter("k", 5)).toBe(true);
    expect((await store.getKey("k"))?.counter).toBe(6);
  });

  it("advanceCounter returns false for an unknown key", async () => {
    expect(await store.advanceCounter("nope", 1)).toBe(false);
  });
});
