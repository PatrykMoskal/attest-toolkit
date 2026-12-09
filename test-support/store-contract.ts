// Test-only code, not published. Shared by every AttestStore implementation.
import { describe, expect, it } from "vitest";
import type { AttestKeyRecord, AttestStore } from "../packages/attest-core/src/index.js";

const rec: AttestKeyRecord = {
  publicKey: "pk",
  counter: 4,
  environment: "production",
  createdAt: 1_700_000_000_000,
};

export function runStoreContract(
  name: string,
  make: () => Promise<{ store: AttestStore; close(): Promise<void> }>,
): void {
  describe(`${name} store contract`, () => {
    async function withStore(fn: (store: AttestStore) => Promise<void>): Promise<void> {
      const { store, close } = await make();
      try {
        await fn(store);
      } finally {
        await close();
      }
    }

    it("consumes nonce once", () =>
      withStore(async (store) => {
        await store.putNonce("n1", 60, "assert");
        expect(await store.consumeNonce("n1", "assert")).toBe("ok");
        expect(await store.consumeNonce("n1", "assert")).toBe("reused");
      }));

    it("a nonce only works for its purpose, and a mismatch does not burn it", () =>
      withStore(async (store) => {
        await store.putNonce("n", 60, "attest");
        expect(await store.consumeNonce("n", "assert")).toBe("unknown");
        expect(await store.consumeNonce("n", "attest")).toBe("ok");
      }));

    it("an unknown nonce reports unknown", () =>
      withStore(async (store) => {
        expect(await store.consumeNonce("nope", "assert")).toBe("unknown");
      }));

    it("an expired nonce reports expired, not unknown", () =>
      withStore(async (store) => {
        await store.putNonce("e", 1, "assert");
        await new Promise((r) => setTimeout(r, 1100));
        expect(await store.consumeNonce("e", "assert")).toBe("expired");
      }));

    it("an unconsumed nonce reports expired late in the tombstone window, then unknown after 2 × TTL", () =>
      withStore(async (store) => {
        // Both nonces start together (ttl 1 s): the waits are cumulative, 2.5 s in total.
        await store.putNonce("late", 1, "assert");
        await store.putNonce("gone", 1, "assert");
        await new Promise((r) => setTimeout(r, 1500));
        expect(await store.consumeNonce("late", "assert")).toBe("expired");
        await new Promise((r) => setTimeout(r, 1000));
        expect(await store.consumeNonce("gone", "assert")).toBe("unknown");
      }));

    it("ttlSec must be a positive integer", () =>
      withStore(async (store) => {
        for (const ttl of [0, -1, 1.5, Number.NaN]) {
          await expect(store.putNonce("t", ttl, "assert")).rejects.toThrow(TypeError);
        }
      }));

    it("saveKey does not overwrite", () =>
      withStore(async (store) => {
        expect(await store.saveKey("k", rec)).toBe(true);
        expect(await store.saveKey("k", { ...rec, publicKey: "other" })).toBe(false);
        expect((await store.getKey("k"))?.publicKey).toBe("pk");
      }));

    it("getKey returns the full record", () =>
      withStore(async (store) => {
        await store.saveKey("k", { ...rec, environment: "development", validationCategory: 2 });
        expect(await store.getKey("k")).toEqual({
          ...rec,
          environment: "development",
          validationCategory: 2,
        });
      }));

    it("getKey returns null for an unknown key", () =>
      withStore(async (store) => {
        expect(await store.getKey("nope")).toBeNull();
      }));

    it("advanceCounter keeps the max in any order", () =>
      withStore(async (store) => {
        await store.saveKey("k", rec);
        expect(await store.advanceCounter("k", 6)).toBe(true);
        expect(await store.advanceCounter("k", 5)).toBe(true);
        expect((await store.getKey("k"))?.counter).toBe(6);
      }));

    it("advanceCounter returns false for an unknown key", () =>
      withStore(async (store) => {
        expect(await store.advanceCounter("nope", 1)).toBe(false);
      }));

    it("exactly one winner under concurrent consume", () =>
      withStore(async (store) => {
        await store.putNonce("race", 60, "assert");
        const results = await Promise.all(
          Array.from({ length: 100 }, () => store.consumeNonce("race", "assert")),
        );
        expect(results.filter((r) => r === "ok").length).toBe(1);
        expect(results.filter((r) => r === "reused").length).toBe(99);
      }));

    it("exactly one winner under concurrent saveKey", () =>
      withStore(async (store) => {
        const results = await Promise.all(
          Array.from({ length: 20 }, (_, i) => store.saveKey("k", { ...rec, publicKey: `pk${i}` })),
        );
        expect(results.filter(Boolean).length).toBe(1);
      }));

    it("concurrent advanceCounter ends at the max", () =>
      withStore(async (store) => {
        await store.saveKey("k", { ...rec, counter: 0 });
        await Promise.all(Array.from({ length: 100 }, (_, i) => store.advanceCounter("k", i + 1)));
        expect((await store.getKey("k"))?.counter).toBe(100);
      }));
  });
}
