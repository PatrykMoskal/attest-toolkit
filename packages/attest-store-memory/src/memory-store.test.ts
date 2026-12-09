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
