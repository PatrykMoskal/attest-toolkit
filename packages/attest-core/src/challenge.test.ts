import { describe, expect, it } from "vitest";
import { challengeExpiresAt, generateNonce } from "./challenge.js";

describe("challenge", () => {
  it("generates unique nonces", () => {
    const a = generateNonce();
    const b = generateNonce();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(10);
  });

  it("computes expiry", () => {
    const iso = challengeExpiresAt(300, Date.parse("2020-01-01T00:00:00.000Z"));
    expect(iso).toBe("2020-01-01T00:05:00.000Z");
  });
});
