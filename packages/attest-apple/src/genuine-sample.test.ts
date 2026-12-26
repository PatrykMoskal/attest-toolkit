import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createNodeAppAttestHooks, verifyIosAttestation } from "./verifier.js";

// Genuine Apple proofs from another project's app; provenance and license are in the README there.
const sample = JSON.parse(
  readFileSync(
    new URL(
      "../../../test-vectors/third-party/devicecheck-appattest/ios-14.4.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as {
  teamIdentifier: string;
  bundleIdentifier: string;
  keyId: string;
  attestation: { challengeB64: string; attestationB64: string };
  assertion: { payloadB64: string; assertionB64: string; counter: number };
};

const hooks = createNodeAppAttestHooks();
const config = {
  appIds: [`${sample.teamIdentifier}.${sample.bundleIdentifier}`],
  allowDevelopmentEnvironment: true,
  allowedValidationCategories: [4],
};
const input = {
  attestationB64: sample.attestation.attestationB64,
  challenge: Buffer.from(sample.attestation.challengeB64, "base64").toString("utf8"),
  keyId: sample.keyId,
};

describe("genuine iPhone sample (third-party)", () => {
  it("accepts the attestation, and its key verifies the assertion", async () => {
    const r = await verifyIosAttestation(hooks, config, input);
    if (!r.ok) throw new Error(r.reason);
    expect(r.environment).toBe("development");

    // The payload is not in our METHOD/PATH/NONCE/BODY format, so this calls the hook directly.
    const assertion = {
      assertion: Buffer.from(sample.assertion.assertionB64, "base64"),
      payload: Buffer.from(sample.assertion.payloadB64, "base64"),
      publicKey: r.publicKey,
      bundleIdentifier: sample.bundleIdentifier,
      teamIdentifier: sample.teamIdentifier,
    };
    expect(await hooks.verifyAssertion(assertion)).toEqual({ signCount: sample.assertion.counter });
    await expect(
      hooks.verifyAssertion({ ...assertion, payload: Buffer.from("changed") }),
    ).rejects.toThrow("invalid signature");
  });

  it("rejects the development attestation in a production config", async () => {
    const production = { ...config, allowDevelopmentEnvironment: false };
    expect(await verifyIosAttestation(hooks, production, input)).toEqual({
      ok: false,
      reason: "ENVIRONMENT_MISMATCH",
    });
  });

  it.each([
    ["another challenge", config, { ...input, challenge: "other" }],
    ["another app ID", { ...config, appIds: ["TEAM123456.com.bankhost"] }, input],
    ["a changed certificate", config, { ...input, attestationB64: flipBit(input.attestationB64) }],
  ])("rejects %s", async (_name, cfg, changed) => {
    expect(await verifyIosAttestation(hooks, cfg, changed)).toMatchObject({
      ok: false,
      reason: "SIGNATURE_INVALID",
    });
  });
});

function flipBit(b64: string): string {
  const bytes = Buffer.from(b64, "base64");
  bytes.writeUInt8(bytes.readUInt8(400) ^ 1, 400);
  return bytes.toString("base64");
}
