import { describe, expect, it } from "vitest";
import { MemoryAttestStore } from "./memory-store.js";

describe("MemoryAttestStore", () => {
  it("consumes nonce once", async () => {
    const store = new MemoryAttestStore();
    await store.putNonce("n1", 60);
    expect(await store.consumeNonce("n1")).toBe("ok");
    expect(await store.consumeNonce("n1")).toBe("reused");
  });

  it("compareAndSetCounter allows monotonic update", async () => {
    const store = new MemoryAttestStore();
    await store.saveKey("k1", "pk", 0);
    expect(await store.compareAndSetCounter("k1", 0, 1)).toBe(true);
    expect(await store.compareAndSetCounter("k1", 0, 2)).toBe(false);
    expect(await store.compareAndSetCounter("k1", 1, 2)).toBe(true);
  });

  it("exactly one winner under concurrent consume", async () => {
    const store = new MemoryAttestStore();
    await store.putNonce("race", 60);
    const results = await Promise.all(
      Array.from({ length: 100 }, () => store.consumeNonce("race")),
    );
    const ok = results.filter((r) => r === "ok");
    const reused = results.filter((r) => r === "reused");
    expect(ok.length).toBe(1);
    expect(reused.length).toBe(99);
  });

  it("exactly one winner under concurrent CAS", async () => {
    const store = new MemoryAttestStore();
    await store.saveKey("k", "pk", 0);
    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        store.compareAndSetCounter("k", 0, i + 1),
      ),
    );
    expect(results.filter(Boolean).length).toBe(1);
    const key = await store.getKey("k");
    expect(key?.counter).toBeGreaterThan(0);
  });
});