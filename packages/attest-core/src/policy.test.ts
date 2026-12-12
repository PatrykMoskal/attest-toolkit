import { describe, expect, it } from "vitest";
import {
  REASON_CLASS,
  evaluatePolicy,
  require,
  resolvePolicy,
  unverifiedVerdict,
} from "./policy.js";
import type { Verdict } from "./types.js";

const trustedVerdict: Verdict = {
  trusted: true,
  platform: "ios",
  app: "genuine",
  device: "strong",
  risk: "low",
  reasons: [],
  raw: {},
};

describe("evaluatePolicy", () => {
  it("allows when requirements match", () => {
    const policy = require({ app: "genuine", device: ["strong", "standard"] })
      .onUnverified("deny")
      .onFail("step-up")
      .build();
    expect(evaluatePolicy(trustedVerdict, policy)).toBe("allow");
  });

  it("denies unverified devices", () => {
    const policy = require({ app: "genuine" }).onUnverified("deny").onFail("step-up").build();
    const verdict: Verdict = {
      ...trustedVerdict,
      device: "unverified",
      trusted: false,
    };
    expect(evaluatePolicy(verdict, policy)).toBe("deny");
  });

  it("steps up on fail when configured", () => {
    const policy = require({ app: "genuine", device: ["strong"] })
      .onUnverified("deny")
      .onFail("step-up")
      .build();
    const verdict: Verdict = {
      ...trustedVerdict,
      device: "basic",
    };
    expect(evaluatePolicy(verdict, policy)).toBe("step-up");
  });

  it("unverifiedVerdict is high risk", () => {
    const v = unverifiedVerdict("android");
    expect(v.device).toBe("unverified");
    expect(v.platform).toBe("android");
  });

  it("fails when app requirement mismatches", () => {
    const policy = require({ app: "genuine" }).onFail("deny").build();
    const verdict: Verdict = {
      ...trustedVerdict,
      app: "unrecognized",
    };
    expect(evaluatePolicy(verdict, policy)).toBe("deny");
  });

  it("denies when not trusted, whatever onFail says", () => {
    const policy = require({ app: "genuine" }).onFail("step-up").build();
    const verdict: Verdict = { ...trustedVerdict, trusted: false };
    expect(evaluatePolicy(verdict, policy)).toBe("deny");
  });

  it.each([
    "NONCE_UNKNOWN",
    "NONCE_REUSED",
    "NONCE_EXPIRED",
    "HASH_MISMATCH",
    "SIGNATURE_INVALID",
    "COUNTER_REGRESSED",
    "KEY_UNKNOWN",
    "TOKEN_EXPIRED",
    "ENVIRONMENT_MISMATCH",
  ] as const)("denies %s even when onFail is step-up", (reason) => {
    const policy = require({}).onUnverified("allow").onFail("step-up").build();
    const verdict: Verdict = {
      ...trustedVerdict,
      trusted: false,
      reasons: [reason],
    };
    expect(evaluatePolicy(verdict, policy)).toBe("deny");
  });

  it("denies a hard reason even when the verdict is unverified and onUnverified is allow", () => {
    const policy = require({}).onUnverified("allow").onFail("allow").build();
    const verdict: Verdict = {
      ...unverifiedVerdict(),
      reasons: ["UNSUPPORTED_DEVICE", "HASH_MISMATCH"],
    };
    expect(evaluatePolicy(verdict, policy)).toBe("deny");
  });

  it("an untrusted verdict with only soft reasons is denied even under onFail(allow)", () => {
    const policy = require({}).onFail("allow").build();
    const verdict: Verdict = {
      ...trustedVerdict,
      trusted: false,
      device: "standard",
      reasons: ["APP_UNRECOGNIZED"],
    };
    expect(evaluatePolicy(verdict, policy)).toBe("deny");
  });

  it("an unverified verdict still follows onUnverified", () => {
    expect(
      evaluatePolicy(
        unverifiedVerdict(),
        require({}).onUnverified("step-up").onFail("deny").build(),
      ),
    ).toBe("step-up");
  });

  it("steps up a trusted verdict that misses a requirement when onFail is step-up", () => {
    const policy = require({ device: ["strong"] })
      .onFail("step-up")
      .build();
    expect(evaluatePolicy({ ...trustedVerdict, device: "basic" }, policy)).toBe("step-up");
  });

  it("denies DEVICE_INTEGRITY_LOW when untrusted, even when onFail is step-up", () => {
    const policy = require({}).onUnverified("deny").onFail("step-up").build();
    const verdict: Verdict = {
      ...trustedVerdict,
      trusted: false,
      device: "none",
      reasons: ["DEVICE_INTEGRITY_LOW"],
    };
    expect(evaluatePolicy(verdict, policy)).toBe("deny");
  });

  it("denies APP_UNRECOGNIZED when untrusted, even when onFail is step-up", () => {
    const policy = require({}).onUnverified("deny").onFail("step-up").build();
    const verdict: Verdict = {
      ...trustedVerdict,
      trusted: false,
      app: "unrecognized",
      reasons: ["APP_UNRECOGNIZED"],
    };
    expect(evaluatePolicy(verdict, policy)).toBe("deny");
  });

  it("still allows unverified when onUnverified is allow", () => {
    const policy = require({}).onUnverified("allow").onFail("deny").build();
    expect(evaluatePolicy(unverifiedVerdict(), policy)).toBe("allow");
  });
});

describe("resolvePolicy", () => {
  it("accepts a builder without .build()", () => {
    expect(resolvePolicy(require({ app: "genuine" }).onFail("deny"))).toEqual({
      requirements: { app: "genuine" },
      onUnverified: "deny",
      onFail: "deny",
    });
  });

  it("accepts a plain PolicyConfig", () => {
    const config = {
      requirements: { device: ["strong" as const] },
      onUnverified: "allow" as const,
      onFail: "step-up" as const,
    };
    expect(resolvePolicy(config)).toEqual(config);
  });

  it.each([
    ["capitalised action", { requirements: {}, onUnverified: "deny", onFail: "Deny" }],
    ["unknown action", { requirements: {}, onUnverified: "block", onFail: "deny" }],
    ["missing onFail", { requirements: {}, onUnverified: "deny" }],
    ["typo key", { requirements: {}, onUnverified: "deny", onfail: "deny" }],
    [
      "unknown device level",
      { requirements: { device: ["high"] }, onUnverified: "deny", onFail: "deny" },
    ],
    ["missing requirements", { onUnverified: "deny", onFail: "deny" }],
    [
      "requirements.trusted (removed, K4)",
      { requirements: { trusted: true }, onUnverified: "deny", onFail: "deny" },
    ],
  ])("throws TypeError for %s", (_name, input) => {
    expect(() => resolvePolicy(input as never)).toThrow(TypeError);
    expect(() => resolvePolicy(input as never)).toThrow(/attest: invalid policy/);
  });
});

describe("REASON_CLASS (K5)", () => {
  it("REASON_CLASS classifies every code per K5", () => {
    expect(
      Object.entries(REASON_CLASS)
        .filter(([, c]) => c === "soft")
        .map(([k]) => k)
        .sort(),
    ).toEqual(["APP_UNRECOGNIZED", "DEVICE_INTEGRITY_LOW"]);
    expect(REASON_CLASS.UNSUPPORTED_DEVICE).toBe("unverified");
    expect(Object.values(REASON_CLASS).filter((c) => c === "hard")).toHaveLength(9);
  });
});
