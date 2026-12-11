import { ATTEST_HEADERS } from "@attest-toolkit/core";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import { describe, expect, it, vi } from "vitest";

describe("optional platform peers", () => {
  it("names @attest-toolkit/apple when it is not installed and an iOS assertion arrives", async () => {
    vi.resetModules();
    vi.doMock("@attest-toolkit/apple", () => {
      throw new Error("Cannot find module '@attest-toolkit/apple'");
    });
    const { verifyAttestedRequest } = await import("./verify.js");
    const { resolveAttestSetup } = await import("./setup.js");
    const store = new MemoryAttestStore();
    await store.putNonce("n1", 300, "assert");
    await store.saveKey("kid", {
      publicKey: "pk",
      counter: 0,
      environment: "production",
      createdAt: 0,
    });

    await expect(
      verifyAttestedRequest(
        {
          store,
          ...resolveAttestSetup({
            store,
            config: { mode: "real", nonceTtlSec: 300, apple: { appIds: ["TEAM.com.example"] } },
            appleHooks: { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() },
          }),
        },
        {
          method: "POST",
          path: "/x",
          headers: {
            [ATTEST_HEADERS.platform]: "ios",
            [ATTEST_HEADERS.nonce]: "n1",
            [ATTEST_HEADERS.keyId]: "kid",
            [ATTEST_HEADERS.assertion]: Buffer.from("a").toString("base64"),
          },
          bodyBytes: new Uint8Array(),
        },
      ),
    ).rejects.toThrow("@attest-toolkit/apple");
    vi.doUnmock("@attest-toolkit/apple");
  });
});
