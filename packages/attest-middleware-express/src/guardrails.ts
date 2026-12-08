import { assertProdGuardrails, type AttestServerConfig } from "attest-core";

let mockWarningShown = false;

/**
 * Runs at construction of every entry point (createAttestRouter, attest,
 * attestMiddleware). Throws on an unsafe config; warns once per process in
 * mock mode.
 */
export function runGuardrails(config: AttestServerConfig): void {
  assertProdGuardrails(process.env, config);
  if (config.mode === "mock" && !mockWarningShown) {
    mockWarningShown = true;
    console.warn(
      "[attest] mock mode is ON: verdicts come from X-Attest-Mock-Verdict. Never use in production.",
    );
  }
}
