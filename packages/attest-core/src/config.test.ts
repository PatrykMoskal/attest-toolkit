import { describe, expect, it } from "vitest";
import { assertProdGuardrails, validateProdGuardrails } from "./config.js";

describe("prod guardrails", () => {
  it("blocks mock in production", () => {
    const r = validateProdGuardrails("production", {
      mode: "mock",
      nonceTtlSec: 300,
      allowDevelopmentEnvironment: false,
    });
    expect(r.ok).toBe(false);
  });

  it("skips checks outside production", () => {
    const r = validateProdGuardrails("development", {
      mode: "mock",
      nonceTtlSec: 300,
      allowDevelopmentEnvironment: true,
    });
    expect(r.ok).toBe(true);
  });

  it("blocks allowDevelopmentEnvironment in production", () => {
    const r = validateProdGuardrails("production", {
      mode: "real",
      nonceTtlSec: 300,
      allowDevelopmentEnvironment: true,
    });
    expect(r.ok).toBe(false);
  });

  it("allows real production config", () => {
    const r = validateProdGuardrails("prod", {
      mode: "real",
      nonceTtlSec: 300,
      allowDevelopmentEnvironment: false,
    });
    expect(r.ok).toBe(true);
  });
});

describe("assertProdGuardrails", () => {
  it("throws when invalid", () => {
    expect(() =>
      assertProdGuardrails("production", {
        mode: "mock",
        nonceTtlSec: 300,
        allowDevelopmentEnvironment: false,
      }),
    ).toThrow();
  });
});