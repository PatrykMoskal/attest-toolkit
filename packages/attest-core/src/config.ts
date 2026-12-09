import { attestServerConfigSchema } from "./schemas.js";
import type { AttestServerConfig, ResolvedAttestServerConfig } from "./types.js";

/**
 * K12: parse and default the server config. Throws TypeError at construction
 * so a bad config never reaches a request.
 */
export function resolveServerConfig(input: AttestServerConfig): ResolvedAttestServerConfig {
  const parsed = attestServerConfigSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new TypeError(`attest: invalid config: ${issues}`);
  }
  return parsed.data;
}

export type ProdGuardrailResult = { ok: true } | { ok: false; reason: string };

/** Environment variables the guardrail reads (pass `process.env` on Node). */
export type GuardrailEnv = Readonly<Record<string, string | undefined>>;

const DEV_ENVIRONMENTS: ReadonlySet<string> = new Set(["development", "test", "sit"]);

/**
 * Allow-list: only `development`, `test` and `sit` (case-insensitive) are
 * development. Everything else, including an unset NODE_ENV, is production.
 */
export function isDevEnvironment(nodeEnv: string | undefined): boolean {
  return DEV_ENVIRONMENTS.has((nodeEnv ?? "").trim().toLowerCase());
}

export function validateProdGuardrails(
  env: GuardrailEnv,
  config: ResolvedAttestServerConfig,
): ProdGuardrailResult {
  const nodeEnv = JSON.stringify(env.NODE_ENV ?? null);
  if (config.mode === "mock" && env.ATTEST_ALLOW_MOCK !== "1") {
    return {
      ok: false,
      reason: `mode=mock requires ATTEST_ALLOW_MOCK=1 (NODE_ENV=${nodeEnv})`,
    };
  }
  if (isDevEnvironment(env.NODE_ENV)) {
    return { ok: true };
  }
  const offending =
    config.mode === "mock"
      ? "mode=mock"
      : config.apple?.allowDevelopmentEnvironment
        ? "apple.allowDevelopmentEnvironment=true"
        : config.apple?.allowedValidationCategories.includes(3)
          ? "apple.allowedValidationCategories includes 3 (development-signed)"
          : config.debug
            ? "debug=true"
            : undefined;
  if (offending) {
    return {
      ok: false,
      reason: `Production server must not run with ${offending} (NODE_ENV=${nodeEnv}; development needs NODE_ENV in development, test or sit)`,
    };
  }
  return { ok: true };
}

export function assertProdGuardrails(env: GuardrailEnv, config: ResolvedAttestServerConfig): void {
  const result = validateProdGuardrails(env, config);
  if (!result.ok) {
    throw new Error(result.reason);
  }
}
