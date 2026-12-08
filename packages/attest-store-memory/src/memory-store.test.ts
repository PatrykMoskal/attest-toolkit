import type { AttestKeyRecord } from "attest-core";
import { describe, expect, it } from "vitest";
import { MemoryAttestStore } from "./memory-store.js";

const rec: AttestKeyRecord = {
  publicKey: "pk",
  counter: 4,
  environment: "production",
  createdAt: 1_700_000_000_000,
};

describe("MemoryAttestStore", () => {
  it("consumes nonce once", async () => {
    const store = new MemoryAttestStore();
    await store.putNonce("n1", 60, "assert");
    expect(await store.consumeNonce("n1", "assert")).toBe("ok");
    expect(await store.consumeNonce("n1", "assert")).toBe("reused");
  });

  it("a nonce only works for its purpose, and a mismatch does not burn it", async () => {
    const store = new MemoryAttestStore();
    await store.putNonce("n", 60, "attest");
    expect(await store.consumeNonce("n", "assert")).toBe("unknown");
    expect(await store.consumeNonce("n", "attest")).toBe("ok");
  });

  it("saveKey does not overwrite", async () => {
    const store = new MemoryAttestStore();
    expect(await store.saveKey("k", rec)).toBe(true);
    expect(await store.saveKey("k", { ...rec, publicKey: "other" })).toBe(false);
    expect((await store.getKey("k"))?.publicKey).toBe("pk");
  });

  it("getKey returns the full record", async () => {
    const store = new MemoryAttestStore();
    await store.saveKey("k", { ...rec, environment: "development", validationCategory: 2 });
    expect(await store.getKey("k")).toEqual({
      ...rec,
      environment: "development",
      validationCategory: 2,
    });
  });

  it("advanceCounter keeps the max in any order", async () => {
    const store = new MemoryAttestStore();
    await store.saveKey("k", rec);
    expect(await store.advanceCounter("k", 6)).toBe(true);
    expect(await store.advanceCounter("k", 5)).toBe(true);
    expect((await store.getKey("k"))?.counter).toBe(6);
  });

  it("advanceCounter returns false for an unknown key", async () => {
    const store = new MemoryAttestStore();
    expect(await store.advanceCounter("nope", 1)).toBe(false);
  });

  it("exactly one winner under concurrent consume", async () => {
    const store = new MemoryAttestStore();
    await store.putNonce("race", 60, "assert");
    const results = await Promise.all(
      Array.from({ length: 100 }, () => store.consumeNonce("race", "assert")),
    );
    expect(results.filter((r) => r === "ok").length).toBe(1);
    expect(results.filter((r) => r === "reused").length).toBe(99);
  });

  it("exactly one winner under concurrent saveKey", async () => {
    const store = new MemoryAttestStore();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        store.saveKey("k", { ...rec, publicKey: `pk${i}` }),
      ),
    );
    expect(results.filter(Boolean).length).toBe(1);
  });

  it("concurrent advanceCounter ends at the max", async () => {
    const store = new MemoryAttestStore();
    await store.saveKey("k", { ...rec, counter: 0 });
    await Promise.all(
      Array.from({ length: 100 }, (_, i) => store.advanceCounter("k", i + 1)),
    );
    expect((await store.getKey("k"))?.counter).toBe(100);
  });
});
