import {
  assertProdGuardrails,
  resolveServerConfig,
  type ResolvedAttestServerConfig,
} from "@attest-toolkit/core";
import type { AppleVerifierConfig, AppleVerifyHooks } from "@attest-toolkit/apple";
import type { GoogleDecodeHooks, GoogleVerifierConfig } from "@attest-toolkit/google";
import type { AttestMiddlewareDeps } from "./types.js";

/** Everything an entry point needs, resolved once at construction. */
export interface AttestSetup {
  config: ResolvedAttestServerConfig;
  apple?: { hooks: AppleVerifyHooks; config: AppleVerifierConfig };
  google?: { hooks: GoogleDecodeHooks; config: GoogleVerifierConfig };
}

/** Deps keys removed by K12: fail loudly instead of ignoring them. */
const REMOVED_DEPS = ["googleConfig", "googleDecode"] as const;

let mockWarningShown = false;

/**
 * Runs at construction of every entry point (createAttestRouter, attest,
 * attestMiddleware): parses the config (K12), runs the production guardrails
 * (K13) and checks that the configured verifiers are complete.
 */
export function resolveAttestSetup(deps: AttestMiddlewareDeps): AttestSetup {
  for (const key of REMOVED_DEPS) {
    if (key in deps && (deps as unknown as Record<string, unknown>)[key] !== undefined) {
      throw new TypeError(
        `attest: deps.${key} was removed in 1.0; use config.google and googleHooks`,
      );
    }
  }
  const config = resolveServerConfig(deps.config);
  assertProdGuardrails(process.env, config);
  if (config.mode === "mock" && !mockWarningShown) {
    mockWarningShown = true;
    console.warn(
      "[attest] mock mode is ON: verdicts come from X-Attest-Mock-Verdict. Never use in production.",
    );
  }

  if (deps.appleHooks && !config.apple) {
    throw new TypeError("attest: appleHooks needs config.apple");
  }
  if (deps.googleHooks && !config.google) {
    throw new TypeError("attest: googleHooks needs config.google");
  }
  if (
    deps.googleHooks?.packageName !== undefined &&
    config.google &&
    deps.googleHooks.packageName !== config.google.packageName
  ) {
    throw new TypeError(
      "attest: googleHooks.packageName differs from config.google.packageName; use one package name",
    );
  }
  const setup: AttestSetup = { config };
  if (deps.appleHooks && config.apple) {
    setup.apple = {
      hooks: deps.appleHooks,
      config: {
        appIds: config.apple.appIds,
        allowDevelopmentEnvironment: config.apple.allowDevelopmentEnvironment,
        allowedValidationCategories: config.apple.allowedValidationCategories,
      },
    };
  }
  if (deps.googleHooks && config.google) {
    setup.google = { hooks: deps.googleHooks, config: config.google };
  }
  if (config.mode === "real" && !setup.apple && !setup.google) {
    throw new TypeError(
      "attest: mode=real needs at least one platform verifier (appleHooks + config.apple or googleHooks + config.google)",
    );
  }
  return setup;
}
