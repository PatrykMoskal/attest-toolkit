import { ATTEST_HEADERS } from "attest-core";
import { MemoryAttestStore } from "attest-store-memory";
import { describe, expect, it, vi } from "vitest";
import { verifyAttestedRequest } from "./verify.js";

describe("verifyAttestedRequest", () => {
  it("returns COUNTER_REGRESSED when compareAndSetCounter fails", async () => {
    const store = new MemoryAttestStore();
    const nonce = "nonce-1";
    await store.putNonce(nonce, 300);
    await store.saveKey("kid", "pk", 0);

    vi.spyOn(store, "compareAndSetCounter").mockResolvedValue(false);

    const { verdict } = await verifyAttestedRequest(
      {
        store,
        config: {
          mode: "real",
          nonceTtlSec: 300,
          allowDevelopmentEnvironment: true,
        },
        appleHooks: {
          verifyAttestation: vi.fn(),
          verifyAssertion: vi.fn().mockResolvedValue({ signCount: 1 }),
        },
      },
      {
        method: "POST",
        path: "/transfer",
        headers: {
          [ATTEST_HEADERS.platform]: "ios",
          [ATTEST_HEADERS.nonce]: nonce,
          [ATTEST_HEADERS.keyId]: "kid",
          [ATTEST_HEADERS.assertion]: Buffer.from("assertion").toString(
            "base64",
          ),
        },
        bodyBytes: new TextEncoder().encode("{}"),
      },
    );

    expect(verdict.trusted).toBe(false);
    expect(verdict.reasons).toContain("COUNTER_REGRESSED");
  });
});