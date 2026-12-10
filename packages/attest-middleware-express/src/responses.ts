import type { PolicyAction, ReasonCode, Verdict } from "@attest-toolkit/core";
import type { Response } from "express";

/** K1: the `error` values an attest response can carry. */
export type AttestErrorCode =
  | "attest_denied"
  | "attest_step_up"
  | "attest_key_unknown"
  | "payload_too_large"
  | "attest_unavailable"
  | "invalid_request"
  | "rate_limited"
  | "verifier_not_configured"
  | "key_exists"
  | "unsupported_media_type"
  | "request_timeout";

/** K1: every non-2xx attest body. `verdict` only when `config.debug` is on. */
export interface AttestErrorBody {
  error: AttestErrorCode;
  reasons: ReasonCode[];
  verdict?: Verdict;
}

export function sendAttestError(
  res: Response,
  status: number,
  error: AttestErrorCode,
  reasons: ReasonCode[] = [],
  debugVerdict?: Verdict,
): void {
  const body: AttestErrorBody = { error, reasons };
  if (debugVerdict) body.verdict = debugVerdict;
  res.status(status).json(body);
}

/**
 * Status for a non-allow policy result. KEY_UNKNOWN wins over the action so
 * the client can always recognise "re-attest" (B5).
 */
export function rejectionFor(
  action: PolicyAction,
  reasons: readonly ReasonCode[],
): { status: 401 | 403 | 428; error: AttestErrorCode } {
  if (reasons.includes("KEY_UNKNOWN")) {
    return { status: 401, error: "attest_key_unknown" };
  }
  if (action === "step-up") {
    return { status: 428, error: "attest_step_up" };
  }
  return { status: 403, error: "attest_denied" };
}
