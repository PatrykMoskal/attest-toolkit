import { expect, it } from "vitest";

// Freezes the public runtime surface of the built package (SPEC 7.12).
it("exports exactly the documented runtime API", async () => {
  const mod = await import("../dist/index.js");
  expect(Object.keys(mod).sort()).toEqual([
    "ATTEST_HEADERS",
    "AttestDependencyError",
    "REASON_CLASS",
    "assertProdGuardrails",
    "attestServerConfigSchema",
    "challengeExpiresAt",
    "computeClientHash",
    "concatClientHashPayload",
    "encodeClientHashBase64",
    "evaluatePolicy",
    "generateNonce",
    "iosAttestBodySchema",
    "isDevEnvironment",
    "require",
    "resolvePolicy",
    "resolveServerConfig",
    "unverifiedVerdict",
    "verdictSchema",
  ]);
});
