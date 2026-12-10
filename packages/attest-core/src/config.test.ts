import { describe, expect, it } from "vitest";
import {
  assertProdGuardrails,
  isDevEnvironment,
  resolveServerConfig,
  validateProdGuardrails,
} from "./config.js";

const real = resolveServerConfig({ mode: "real" });
const mock = resolveServerConfig({ mode: "mock" });
const appleDev = resolveServerConfig({
  mode: "real",
  apple: { appIds: ["T.com.b"], allowDevelopmentEnvironment: true },
});

describe("isDevEnvironment", () => {
  it.each(["development", "Development", "TEST", "sit", " test "])("%j is development", (n) =>
    expect(isDevEnvironment(n)).toBe(true),
  );
  it.each([undefined, "", "production", "Production", "staging", "dev"])("%j is production", (n) =>
    expect(isDevEnvironment(n)).toBe(false),
  );
});

describe("validateProdGuardrails", () => {
  it.each([undefined, "production", "Production", "staging", ""])(
    "NODE_ENV=%j is production (debug blocked)",
    (n) => {
      expect(validateProdGuardrails({ NODE_ENV: n }, { ...real, debug: true }).ok).toBe(false);
    },
  );

  it.each(["development", "Development", "TEST", "sit", " test "])(
    "NODE_ENV=%j allows mock with ATTEST_ALLOW_MOCK=1",
    (n) => {
      expect(validateProdGuardrails({ NODE_ENV: n, ATTEST_ALLOW_MOCK: "1" }, mock).ok).toBe(true);
    },
  );

  it("mock needs ATTEST_ALLOW_MOCK=1 even in development", () => {
    const r = validateProdGuardrails({ NODE_ENV: "development" }, mock);
    expect(r).toEqual({ ok: false, reason: expect.stringMatching(/ATTEST_ALLOW_MOCK/) });
  });

  it("blocks mock in production even with ATTEST_ALLOW_MOCK=1", () => {
    const r = validateProdGuardrails({ NODE_ENV: "production", ATTEST_ALLOW_MOCK: "1" }, mock);
    expect(r.ok).toBe(false);
  });

  it("blocks apple.allowDevelopmentEnvironment in production", () => {
    const r = validateProdGuardrails({ NODE_ENV: "production" }, appleDev);
    expect(r).toEqual({
      ok: false,
      reason: expect.stringMatching(/apple\.allowDevelopmentEnvironment/),
    });
  });

  it("production guardrail refuses category 3", () => {
    const cfg = resolveServerConfig({
      mode: "real",
      apple: { appIds: ["T.com.b"], allowedValidationCategories: [3, 4] },
    });
    const r = validateProdGuardrails({ NODE_ENV: "production" }, cfg);
    expect(r).toEqual({ ok: false, reason: expect.stringMatching(/includes 3/) });
  });

  it("development allows category 3", () => {
    const cfg = resolveServerConfig({
      mode: "real",
      apple: { appIds: ["T.com.b"], allowedValidationCategories: [3, 4] },
    });
    expect(validateProdGuardrails({ NODE_ENV: "development" }, cfg)).toEqual({ ok: true });
  });

  it("blocks debug in production and names NODE_ENV", () => {
    const r = validateProdGuardrails({ NODE_ENV: "Production" }, { ...real, debug: true });
    expect(r).toEqual({ ok: false, reason: expect.stringMatching(/debug.*Production/) });
  });

  it("allows a clean real config in production", () => {
    expect(validateProdGuardrails({ NODE_ENV: "production" }, real)).toEqual({
      ok: true,
    });
  });

  it("allows debug and dev flags in development", () => {
    expect(
      validateProdGuardrails({ NODE_ENV: "development" }, { ...appleDev, debug: true }).ok,
    ).toBe(true);
  });
});

describe("assertProdGuardrails", () => {
  it("throws when invalid", () => {
    expect(() => assertProdGuardrails({ NODE_ENV: "production" }, mock)).toThrow();
  });
});
