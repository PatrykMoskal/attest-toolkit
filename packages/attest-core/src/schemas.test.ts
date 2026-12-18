import { describe, expect, it } from "vitest";
import { resolveServerConfig } from "./config.js";
import { challengeResponseSchema, iosAttestBodySchema, verdictSchema } from "./schemas.js";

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

  it("rejects an oversized reasons array with one issue, not one per element (GHSA-mrhx-c7xc-m3w5)", () => {
    const parsed = verdictSchema.safeParse({
      trusted: false,
      platform: "ios",
      app: "unknown",
      device: "unverified",
      risk: "high",
      reasons: Array.from({ length: 100_000 }, () => "NOT_A_CODE"),
      raw: {},
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.length).toBe(1);
  });

  it("accepts every reason code once", () => {
    const parsed = verdictSchema.safeParse({
      trusted: false,
      platform: "android",
      app: "unknown",
      device: "unverified",
      risk: "high",
      reasons: [...verdictSchema.shape.reasons.element.options],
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

  it.each(["", "A".repeat(65), "has space"])("rejects ios keyId %j", (keyId) => {
    expect(iosAttestBodySchema.safeParse({ keyId, attestation: "a", nonce: "n" }).success).toBe(
      false,
    );
  });
});

describe("attestServerConfigSchema (K12)", () => {
  it("applies defaults", () => {
    expect(resolveServerConfig({ mode: "real" })).toEqual({
      mode: "real",
      nonceTtlSec: 300,
      bodyLimitBytes: 102_400,
      debug: false,
      trustProxy: false,
      rateLimits: {
        challengePerIpPerMinute: 120,
        registerPerIpPerMinute: 30,
        registerPerKeyIdPerHour: 10,
      },
    });
  });

  it("accepts partial rateLimits and rejects bad values", () => {
    expect(
      resolveServerConfig({ mode: "real", rateLimits: { registerPerIpPerMinute: 5 } }).rateLimits,
    ).toEqual({
      challengePerIpPerMinute: 120,
      registerPerIpPerMinute: 5,
      registerPerKeyIdPerHour: 10,
    });
    expect(() =>
      resolveServerConfig({ mode: "real", rateLimits: { challengePerIpPerMinute: 0 } }),
    ).toThrow(/rateLimits/);
    expect(() => resolveServerConfig({ mode: "real", rateLimits: { bogus: 1 } as never })).toThrow(
      /rateLimits/,
    );
  });

  it.each([9, 601, 30.5])("rejects nonceTtlSec %s", (n) => {
    expect(() => resolveServerConfig({ mode: "real", nonceTtlSec: n })).toThrow(/nonceTtlSec/);
  });

  it("merges teamId+bundleId into appIds, first and de-duplicated", () => {
    const config = resolveServerConfig({
      mode: "real",
      apple: { teamId: "T", bundleId: "com.b", appIds: ["T.com.c", "T.com.b"] },
    });
    expect(config.apple?.appIds).toEqual(["T.com.b", "T.com.c"]);
  });

  it("apple.teamId with a dot is rejected", () => {
    expect(() =>
      resolveServerConfig({ mode: "real", apple: { teamId: "A.B", bundleId: "c" } } as never),
    ).toThrow(/teamId/);
  });

  it.each([
    [{ teamId: "", bundleId: "b" }],
    [{ teamId: "T" }],
    [{ bundleId: "com.b" }],
    [{}],
    [{ appIds: ["nodot"] }],
    [{ teamId: "A.B", bundleId: "c" }],
  ])("rejects apple %j", (apple) => {
    expect(() => resolveServerConfig({ mode: "real", apple } as never)).toThrow(
      /attest: invalid config/,
    );
  });

  it.each([[[]], [[-1]], [[4294967296]], [[2.5]]])(
    "allowedValidationCategories %j is rejected",
    (allowedValidationCategories) => {
      expect(() =>
        resolveServerConfig({
          mode: "real",
          apple: { appIds: ["T.com.b"], allowedValidationCategories },
        } as never),
      ).toThrow(/attest: invalid config/);
    },
  );

  it("allowedValidationCategories [2, 4] is accepted", () => {
    expect(
      resolveServerConfig({
        mode: "real",
        apple: { appIds: ["T.com.b"], allowedValidationCategories: [2, 4] },
      }).apple?.allowedValidationCategories,
    ).toEqual([2, 4]);
  });

  it("defaults apple flags and allowedValidationCategories to [4]", () => {
    expect(resolveServerConfig({ mode: "real", apple: { appIds: ["T.com.b"] } }).apple).toEqual({
      appIds: ["T.com.b"],
      allowDevelopmentEnvironment: false,
      allowedValidationCategories: [4],
    });
  });

  it("google.maxTokenAgeSec defaults to 60 and is bounded 1-600", () => {
    const g = { packageName: "com.b", cloudProjectNumber: "1" };
    expect(resolveServerConfig({ mode: "real", google: g }).google?.maxTokenAgeSec).toBe(60);
    expect(
      resolveServerConfig({ mode: "real", google: { ...g, maxTokenAgeSec: 600 } }).google
        ?.maxTokenAgeSec,
    ).toBe(600);
    for (const bad of [0, 601, 1.5]) {
      expect(() =>
        resolveServerConfig({ mode: "real", google: { ...g, maxTokenAgeSec: bad } }),
      ).toThrow(/maxTokenAgeSec/);
    }
  });

  it("rejects a non-numeric cloudProjectNumber", () => {
    expect(() =>
      resolveServerConfig({
        mode: "real",
        google: { packageName: "com.b", cloudProjectNumber: "abc" },
      }),
    ).toThrow(/cloudProjectNumber/);
  });

  it("rejects the removed top-level allowDevelopmentEnvironment, naming it", () => {
    expect(() =>
      resolveServerConfig({ mode: "real", allowDevelopmentEnvironment: true } as never),
    ).toThrow(/allowDevelopmentEnvironment/);
  });

  it("throws a TypeError", () => {
    expect(() => resolveServerConfig({ mode: "fake" } as never)).toThrow(TypeError);
  });
});
