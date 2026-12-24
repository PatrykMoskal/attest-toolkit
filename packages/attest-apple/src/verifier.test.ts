import { AttestDependencyError } from "@attest-toolkit/core";
import { describe, expect, it, vi } from "vitest";
import { createNodeAppAttestHooks, verifyIosAssertion, verifyIosAttestation } from "./verifier.js";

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
      {
        appIds: ["TEAM.com.example.app"],
        allowDevelopmentEnvironment: false,
        allowedValidationCategories: [4],
      },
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
      {
        appIds: ["T.com.a", "U.com.b"],
        allowDevelopmentEnvironment: false,
        allowedValidationCategories: [4],
      },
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
      {
        appIds: ["T.com.a", "T.com.b"],
        allowDevelopmentEnvironment: false,
        allowedValidationCategories: [4],
      },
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
      {
        appIds: ["TEAM.com.example.app"],
        allowDevelopmentEnvironment: false,
        allowedValidationCategories: [4],
      },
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
      {
        appIds: ["T.com.a", "T.com.b"],
        allowDevelopmentEnvironment: false,
        allowedValidationCategories: [4],
      },
      attestationInput,
    );
    expect(r).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
    expect(verifyAttestation).toHaveBeenCalledTimes(1);
  });

  it("fails with SIGNATURE_INVALID when no app ID matches", async () => {
    const verifyAttestation = vi.fn().mockRejectedValue(new Error("appId does not match"));
    const r = await verifyIosAttestation(
      { verifyAttestation, verifyAssertion: vi.fn() },
      {
        appIds: ["T.com.a", "T.com.b"],
        allowDevelopmentEnvironment: false,
        allowedValidationCategories: [4],
      },
      attestationInput,
    );
    expect(r).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
    expect(verifyAttestation).toHaveBeenCalledTimes(2);
  });
});

const nodeAppAttest = vi.hoisted(() => ({ verifyAttestation: vi.fn() }));
vi.mock("node-app-attest", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node-app-attest")>()),
  verifyAttestation: nodeAppAttest.verifyAttestation,
}));

describe("A5 — environment and validation category", () => {
  const prod = {
    appIds: ["T.com.a"],
    allowDevelopmentEnvironment: false,
    allowedValidationCategories: [4],
  };
  const attestHooks = (result: unknown) => ({
    verifyAttestation: vi.fn().mockResolvedValue(result),
    verifyAssertion: vi.fn(),
  });
  const rejectingHooks = (message: string) => ({
    verifyAttestation: vi.fn().mockRejectedValue(new Error(message)),
    verifyAssertion: vi.fn(),
  });

  it("a development-environment key is rejected when allowDevelopmentEnvironment is false", async () => {
    const r = await verifyIosAttestation(
      attestHooks({ publicKey: "pk", environment: "development" }),
      prod,
      attestationInput,
    );
    expect(r).toEqual({ ok: false, reason: "ENVIRONMENT_MISMATCH" });
  });

  it("an unknown environment from a custom hook gives ENVIRONMENT_MISMATCH", async () => {
    const r = await verifyIosAttestation(
      attestHooks({ publicKey: "pk", environment: "sandbox" }),
      { ...prod, allowDevelopmentEnvironment: true },
      attestationInput,
    );
    expect(r).toEqual({ ok: false, reason: "ENVIRONMENT_MISMATCH" });
  });

  it("node-app-attest's development-environment rejection gives ENVIRONMENT_MISMATCH", async () => {
    const r = await verifyIosAttestation(
      rejectingHooks("development environment is not allowed"),
      prod,
      attestationInput,
    );
    expect(r).toEqual({ ok: false, reason: "ENVIRONMENT_MISMATCH" });
  });

  it("a category not in allowedValidationCategories is rejected", async () => {
    const r = await verifyIosAttestation(
      attestHooks({ publicKey: "pk", environment: "production", validationCategory: 2 }),
      prod,
      attestationInput,
    );
    expect(r).toEqual({ ok: false, reason: "ENVIRONMENT_MISMATCH" });
  });

  it("node-app-attest's category rejection gives ENVIRONMENT_MISMATCH", async () => {
    const r = await verifyIosAttestation(
      rejectingHooks("validation category is not allowed"),
      prod,
      attestationInput,
    );
    expect(r).toEqual({ ok: false, reason: "ENVIRONMENT_MISMATCH" });
  });

  it("an allowed category is returned with the result", async () => {
    const r = await verifyIosAttestation(
      attestHooks({ publicKey: "pk", environment: "production", validationCategory: 2 }),
      { ...prod, allowedValidationCategories: [2, 4] },
      attestationInput,
    );
    expect(r).toEqual({
      ok: true,
      publicKey: "pk",
      environment: "production",
      validationCategory: 2,
    });
  });

  it("an attestation without the category extension is accepted without one", async () => {
    const r = await verifyIosAttestation(
      attestHooks({ publicKey: "pk", environment: "production" }),
      prod,
      attestationInput,
    );
    expect(r).toEqual({ ok: true, publicKey: "pk", environment: "production" });
  });

  it("passes allowedValidationCategories to the hook", async () => {
    const hooks = attestHooks({ publicKey: "pk", environment: "production" });
    await verifyIosAttestation(hooks, prod, attestationInput);
    expect(hooks.verifyAttestation.mock.calls[0]?.[0]).toMatchObject({
      allowedValidationCategories: [4],
    });
  });

  it("the node-app-attest hook passes authenticatorExtensions and returns the category", async () => {
    nodeAppAttest.verifyAttestation.mockReturnValueOnce({
      keyId: "k",
      publicKey: "pk",
      receipt: Buffer.alloc(0),
      environment: "production",
      validationCategory: 4,
      bundleVersion: "1.0",
    });
    const result = await createNodeAppAttestHooks().verifyAttestation({
      attestation: new Uint8Array(),
      challenge: new Uint8Array(),
      keyId: "k",
      bundleIdentifier: "com.a",
      teamIdentifier: "T",
      allowDevelopmentEnvironment: false,
      allowedValidationCategories: [4],
    });
    expect(nodeAppAttest.verifyAttestation.mock.calls[0]?.[0]).toMatchObject({
      allowDevelopmentEnvironment: false,
      authenticatorExtensions: { allowedValidationCategories: [4] },
    });
    expect(result).toEqual({ publicKey: "pk", environment: "production", validationCategory: 4 });
  });

  it("the node-app-attest hook omits validationCategory when the extension is absent", async () => {
    nodeAppAttest.verifyAttestation.mockReturnValueOnce({
      keyId: "k",
      publicKey: "pk",
      receipt: Buffer.alloc(0),
      environment: "production",
    });
    const result = await createNodeAppAttestHooks().verifyAttestation({
      attestation: new Uint8Array(),
      challenge: new Uint8Array(),
      keyId: "k",
      bundleIdentifier: "com.a",
      teamIdentifier: "T",
      allowDevelopmentEnvironment: false,
      allowedValidationCategories: [4],
    });
    expect(result).toEqual({ publicKey: "pk", environment: "production" });
  });

  const assertHooks = () => ({
    verifyAttestation: vi.fn(),
    verifyAssertion: vi.fn().mockResolvedValue({ signCount: 1 }),
  });

  it("an assertion with a stored development key in a production config gives ENVIRONMENT_MISMATCH", async () => {
    const r = await verifyIosAssertion(assertHooks(), prod, {
      ...assertionInput,
      environment: "development",
    });
    expect(r).toMatchObject({
      ok: false,
      reason: "ENVIRONMENT_MISMATCH",
      verdict: { trusted: false, reasons: ["ENVIRONMENT_MISMATCH"] },
    });
  });

  it("an assertion with a stored category that is no longer allowed gives ENVIRONMENT_MISMATCH", async () => {
    const r = await verifyIosAssertion(assertHooks(), prod, {
      ...assertionInput,
      environment: "production",
      validationCategory: 2,
    });
    expect(r).toMatchObject({
      ok: false,
      reason: "ENVIRONMENT_MISMATCH",
      verdict: { trusted: false, reasons: ["ENVIRONMENT_MISMATCH"] },
    });
  });

  it("a development-environment key with a matched app ID is app genuine", async () => {
    const r = await verifyIosAssertion(
      assertHooks(),
      { ...prod, allowDevelopmentEnvironment: true },
      { ...assertionInput, environment: "development" },
    );
    expect(r).toMatchObject({ ok: true, verdict: { trusted: true, app: "genuine" } });
  });

  it("an assertion with an allowed stored category passes", async () => {
    const r = await verifyIosAssertion(assertHooks(), prod, {
      ...assertionInput,
      environment: "production",
      validationCategory: 4,
    });
    expect(r).toMatchObject({ ok: true, nextCounter: 1 });
  });
});

describe("A8 — apple verifiers rethrow AttestDependencyError (R8)", () => {
  const cfg = {
    appIds: ["TEAM.com.example.app"],
    allowDevelopmentEnvironment: false,
    allowedValidationCategories: [4],
  };
  const dep = new AttestDependencyError("down");
  const hooks = {
    verifyAttestation: () => Promise.reject(dep),
    verifyAssertion: () => Promise.reject(dep),
  };

  it("verifyIosAttestation rethrows it", async () => {
    await expect(verifyIosAttestation(hooks, cfg, attestationInput)).rejects.toBe(dep);
  });

  it("verifyIosAssertion rethrows it", async () => {
    await expect(verifyIosAssertion(hooks, cfg, assertionInput)).rejects.toBe(dep);
  });
});
