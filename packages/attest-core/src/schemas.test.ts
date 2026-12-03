import { describe, expect, it } from "vitest";
import {
  challengeResponseSchema,
  iosAttestBodySchema,
  verdictSchema,
} from "./schemas.js";

describe("schemas", () => {
  it("validates verdict", () => {
    const parsed = verdictSchema.safeParse({
      trusted: true,
      platform: "ios",
      app: "genuine",
      device: "strong",
      risk: "low",
      reasons: [],
      raw: {},
    });
    expect(parsed.success).toBe(true);
  });

  it("validates challenge response", () => {
    const parsed = challengeResponseSchema.safeParse({
      nonce: "abc",
      expiresAt: new Date().toISOString(),
    });
    expect(parsed.success).toBe(true);
  });

  it("validates ios attest body", () => {
    const parsed = iosAttestBodySchema.safeParse({
      keyId: "k",
      attestation: "a",
      nonce: "n",
    });
    expect(parsed.success).toBe(true);
  });
});