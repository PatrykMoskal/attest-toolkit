import { describe, expect, it, vi } from "vitest";
import { verifyIosAssertion, verifyIosAttestation } from "./verifier.js";

const assertionInput = {
  assertionB64: Buffer.from("x").toString("base64"),
  publicKey: "pk",
  keyId: "kid",
  method: "POST",
  path: "/transfer",
  nonce: "n",
  bodyBytes: new Uint8Array(),
  storedCounter: 0,
};

const attestationInput = { attestationB64: "dGVzdA==", challenge: "n", keyId: "k" };

describe("verifyIosAssertion", () => {
  it("detects counter regression", async () => {
    const hooks = {
      verifyAttestation: async () => ({
        publicKey: "pk",
        environment: "production",
      }),
      verifyAssertion: async () => ({ signCount: 1 }),
    };
    const result = await verifyIosAssertion(
      hooks,
      { appIds: ["TEAM.com.example.app"], allowDevelopmentEnvironment: false },
      { ...assertionInput, storedCounter: 5 },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("COUNTER_REGRESSED");
    }
  });

  it("tries each app ID the same way as attestation", async () => {
    const verifyAssertion = vi
      .fn()
      .mockRejectedValueOnce(new Error("appId does not match"))
      .mockResolvedValueOnce({ signCount: 1 });
    const r = await verifyIosAssertion(
      { verifyAttestation: vi.fn(), verifyAssertion },
      { appIds: ["T.com.a", "U.com.b"], allowDevelopmentEnvironment: false },
      assertionInput,
    );
    expect(r.ok).toBe(true);
    expect(verifyAssertion.mock.calls[1]?.[0]).toMatchObject({
      teamIdentifier: "U",
      bundleIdentifier: "com.b",
    });
  });
});

describe("verifyIosAttestation — app IDs", () => {
  it("tries the next app ID when the hook says appId does not match", async () => {
    const verifyAttestation = vi
      .fn()
      .mockRejectedValueOnce(new Error("appId does not match"))
      .mockResolvedValueOnce({ publicKey: "pk", environment: "production" });
    const r = await verifyIosAttestation(
      { verifyAttestation, verifyAssertion: vi.fn() },
      { appIds: ["T.com.a", "T.com.b"], allowDevelopmentEnvironment: false },
      attestationInput,
    );
    expect(r.ok).toBe(true);
    expect(verifyAttestation).toHaveBeenCalledTimes(2);
    expect(verifyAttestation.mock.calls[1]?.[0]).toMatchObject({
      teamIdentifier: "T",
      bundleIdentifier: "com.b",
    });
  });

  it("splits the app ID at the first dot only", async () => {
    const verifyAttestation = vi
      .fn()
      .mockResolvedValue({ publicKey: "pk", environment: "production" });
    await verifyIosAttestation(
      { verifyAttestation, verifyAssertion: vi.fn() },
      { appIds: ["TEAM.com.example.app"], allowDevelopmentEnvironment: false },
      attestationInput,
    );
    expect(verifyAttestation.mock.calls[0]?.[0]).toMatchObject({
      teamIdentifier: "TEAM",
      bundleIdentifier: "com.example.app",
    });
  });

  it("does not try the next app ID for other errors", async () => {
    const verifyAttestation = vi.fn().mockRejectedValue(new Error("invalid attestation"));
    const r = await verifyIosAttestation(
      { verifyAttestation, verifyAssertion: vi.fn() },
      { appIds: ["T.com.a", "T.com.b"], allowDevelopmentEnvironment: false },
      attestationInput,
    );
    expect(r).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
    expect(verifyAttestation).toHaveBeenCalledTimes(1);
  });

  it("fails with SIGNATURE_INVALID when no app ID matches", async () => {
    const verifyAttestation = vi.fn().mockRejectedValue(new Error("appId does not match"));
    const r = await verifyIosAttestation(
      { verifyAttestation, verifyAssertion: vi.fn() },
      { appIds: ["T.com.a", "T.com.b"], allowDevelopmentEnvironment: false },
      attestationInput,
    );
    expect(r).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
    expect(verifyAttestation).toHaveBeenCalledTimes(2);
  });
});
