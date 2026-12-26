import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { sendAttestError } from "./responses.js";

export type AttestStage = "challenge" | "register" | "verify" | "body";

export type AttestErrorCause =
  | "dependency_failed"
  | "verifier_not_configured"
  | "proof_rejected"
  | "body_stream_error"
  | "trust_proxy_unset";

/** O1: where the failure happened and what kind it was. Never sent to clients. */
export type AttestErrorContext = { stage: AttestStage; cause: AttestErrorCause };

export type OnAttestError = (err: unknown, ctx: AttestErrorContext) => void;

// String() throws for null-prototype objects and hostile toString; this runs
// inside a .catch, where a throw would become an unhandled rejection.
function describe(err: unknown): string {
  try {
    return String(err);
  } catch {
    // Plumbing, not a failure: a value that cannot be described still gets a message.
    return "non-Error rejection";
  }
}

export function attachAttestStage(err: unknown, stage: AttestStage): Error {
  const e = err instanceof Error ? err : new Error(describe(err), { cause: err });
  try {
    (e as Error & { attestStage?: AttestStage }).attestStage = stage;
    return e;
  } catch {
    // Plumbing, not a failure: a frozen error is wrapped instead.
    const wrapped = new Error(e.message, { cause: e });
    (wrapped as Error & { attestStage?: AttestStage }).attestStage = stage;
    return wrapped;
  }
}

export function readAttestStage(err: unknown): AttestStage | undefined {
  if (
    err instanceof Error &&
    "attestStage" in err &&
    typeof (err as Error & { attestStage?: string }).attestStage === "string"
  ) {
    return (err as Error & { attestStage: AttestStage }).attestStage;
  }
  return undefined;
}

/**
 * Calls an app callback (onError, onVerdict). A sync throw or an async
 * rejection is swallowed: observability never changes the HTTP outcome.
 */
export function safeInvoke<A extends unknown[]>(
  fn: ((...args: A) => unknown) | undefined,
  ...args: A
): void {
  if (!fn) return;
  try {
    const result = fn(...args);
    if (
      result !== null &&
      typeof result === "object" &&
      typeof (result as Promise<unknown>).then === "function"
    ) {
      void Promise.resolve(result).catch(() => {});
    }
  } catch {
    // Callback failures are the app's problem, not the request's.
  }
}

function clientErrorStatus(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  return typeof status === "number" && status >= 400 && status < 500 ? status : undefined;
}

export function wrapAsync(
  stage: AttestStage,
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    void fn(req, res, next).catch((err) => next(attachAttestStage(err, stage)));
  };
}

export function createAttestErrorHandler(options?: {
  onError?: OnAttestError;
}): ErrorRequestHandler {
  return (err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const stage = readAttestStage(err);
    if (!stage) {
      // Every route error has a stage, so this is the router's own express.json() (K1 envelope).
      const status = clientErrorStatus(err);
      if (status === undefined) next(err);
      else if (status === 413) sendAttestError(res, 413, "payload_too_large");
      else if (status === 415) sendAttestError(res, 415, "unsupported_media_type");
      else sendAttestError(res, 400, "invalid_request");
      return;
    }
    safeInvoke(options?.onError, err, { stage, cause: "dependency_failed" });
    sendAttestError(res, 503, "attest_unavailable");
  };
}
