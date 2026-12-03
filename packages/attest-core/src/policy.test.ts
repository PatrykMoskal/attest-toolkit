import { describe, expect, it } from "vitest";
import { evaluatePolicy, require, unverifiedVerdict } from "./policy.js";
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
    const policy = require({ app: "genuine" })
      .onUnverified("deny")
      .onFail("step-up")
      .build();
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

  it("fails when not trusted", () => {
    const policy = require({ app: "genuine" }).onFail("step-up").build();
    const verdict: Verdict = { ...trustedVerdict, trusted: false };
    expect(evaluatePolicy(verdict, policy)).toBe("step-up");
  });
});