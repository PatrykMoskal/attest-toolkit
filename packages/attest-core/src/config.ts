import type { AttestServerConfig } from "./types.js";

export type ProdGuardrailResult =
  | { ok: true }
  | { ok: false; reason: string };

export function validateProdGuardrails(
  env: string | undefined,
  config: AttestServerConfig,
): ProdGuardrailResult {
  if (env !== "production" && env !== "prod") {
    return { ok: true };
  }
  if (config.mode === "mock") {
    return {
      ok: false,
      reason: "Production server must not run with mode=mock",
    };
  }
  if (config.allowDevelopmentEnvironment) {
    return {
      ok: false,
      reason:
        "Production server must not run with allowDevelopmentEnvironment=true",
    };
  }
  return { ok: true };
}

export function assertProdGuardrails(
  env: string | undefined,
  config: AttestServerConfig,
): void {
  const result = validateProdGuardrails(env, config);
  if (!result.ok) {
    throw new Error(result.reason);
  }
}