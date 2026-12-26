import { afterEach, describe, expect, it, vi } from "vitest";
import { runStoreContract } from "../../../test-support/store-contract.js";
import { MemoryAttestStore } from "./memory-store.js";

runStoreContract("memory", async () => {
  const store = new MemoryAttestStore();
  return { store, close: async () => store.close() };
});

describe("MemoryAttestStore limits", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("putNonce above maxNonces throws", async () => {
    const store = new MemoryAttestStore({ maxNonces: 2 });
    try {
      await store.putNonce("a", 60, "assert");
      await store.putNonce("b", 60, "assert");
      await expect(store.putNonce("c", 60, "assert")).rejects.toThrow();
    } finally {
      store.close();
    }
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects maxNonces %s",
    (maxNonces) => {
      expect(() => new MemoryAttestStore({ maxNonces })).toThrow(TypeError);
    },
  );

  it.each([0, -1, 1.5, Number.NaN, 2_147_483_648])(
    "rejects sweepIntervalMs %s",
    (sweepIntervalMs) => {
      expect(() => new MemoryAttestStore({ sweepIntervalMs })).toThrow(TypeError);
    },
  );

  it("the sweep removes expired entries", async () => {
    vi.useFakeTimers();
    const store = new MemoryAttestStore({ sweepIntervalMs: 1000 });
    try {
      await store.putNonce("a", 1, "assert");
      expect(store.size).toBe(1);
      await vi.advanceTimersByTimeAsync(1500);
      expect(store.size).toBe(1); // tombstone still held
      expect(await store.consumeNonce("a", "assert")).toBe("expired");
      await vi.advanceTimersByTimeAsync(3000); // past expiresAt + ttl, plus a sweep
      expect(store.size).toBe(0);
      expect(await store.consumeNonce("a", "assert")).toBe("unknown");
    } finally {
      store.close();
    }
  });

  it("close clears the sweep timer", () => {
    vi.useFakeTimers();
    const store = new MemoryAttestStore();
    expect(vi.getTimerCount()).toBe(1);
    store.close();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("MemoryAttestStore deleteKey and clear", () => {
  const rec = {
    publicKey: "pk",
    counter: 1,
    environment: "production" as const,
    createdAt: 1_700_000_000_000,
  };

  it("deleteKey removes one key", async () => {
    const store = new MemoryAttestStore();
    try {
      await store.saveKey("a", rec);
      await store.saveKey("b", rec);
      await store.deleteKey("a");
      expect(await store.getKey("a")).toBeNull();
      expect(await store.getKey("b")).not.toBeNull();
    } finally {
      store.close();
    }
  });

  it("clear drops every nonce and key", async () => {
    const store = new MemoryAttestStore();
    try {
      await store.saveKey("a", rec);
      await store.putNonce("n", 60, "assert");
      await store.clear();
      expect(await store.getKey("a")).toBeNull();
      expect(store.size).toBe(0);
      expect(await store.consumeNonce("n", "assert")).toBe("unknown");
    } finally {
      store.close();
    }
  });
});
