import { describe, expect, it } from "vitest";
import { verifyIosAssertion } from "./verifier.js";

describe("verifyIosAssertion", () => {
  it("detects counter regression", async () => {
    const hooks = {
      verifyAttestation: async () => ({
        publicKey: "pk",
        environment: "production",
      }),
      verifyAssertion: async () => ({
        signCount: 1,
        environment: "production",
      }),
    };
    const result = await verifyIosAssertion(
      hooks,
      {
        appIds: [],
        bundleIdentifier: "com.example.app",
        teamIdentifier: "TEAM",
        allowDevelopmentEnvironment: false,
      },
      {
        assertionB64: Buffer.from("x").toString("base64"),
        publicKey: "pk",
        keyId: "kid",
        method: "POST",
        path: "/transfer",
        nonce: "n",
        bodyBytes: new Uint8Array(),
        storedCounter: 5,
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("COUNTER_REGRESSED");
    }
  });
});