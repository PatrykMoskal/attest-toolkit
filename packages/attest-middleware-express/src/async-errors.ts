import type {
  ErrorRequestHandler,
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";
import { sendAttestError } from "./responses.js";

export type AttestErrorContext = { stage: string };

export type OnAttestError = (err: unknown, ctx: AttestErrorContext) => void;

// String() throws for null-prototype objects and hostile toString; this runs
// inside a .catch, where a throw would become an unhandled rejection.
function describe(err: unknown): string {
  try {
    return String(err);
  } catch {
    return "non-Error rejection";
  }
}

export function attachAttestStage(err: unknown, stage: string): Error {
  const e = err instanceof Error ? err : new Error(describe(err), { cause: err });
  try {
    (e as Error & { attestStage?: string }).attestStage = stage;
    return e;
  } catch {
    const wrapped = new Error(e.message, { cause: e });
    (wrapped as Error & { attestStage?: string }).attestStage = stage;
    return wrapped;
  }
}

export function readAttestStage(err: unknown): string | undefined {
  if (
    err instanceof Error &&
    "attestStage" in err &&
    typeof (err as Error & { attestStage?: string }).attestStage === "string"
  ) {
    return (err as Error & { attestStage: string }).attestStage;
  }
  return undefined;
}

function safeOnError(
  onError: OnAttestError | undefined,
  err: unknown,
  ctx: AttestErrorContext,
): void {
  if (!onError) return;
  try {
    const maybePromise = onError(err, ctx) as unknown;
    if (
      maybePromise !== null &&
      typeof maybePromise === "object" &&
      "then" in maybePromise &&
      typeof (maybePromise as Promise<unknown>).then === "function"
    ) {
      void (maybePromise as Promise<unknown>).catch(() => {});
    }
  } catch {
    // Observability must not change the HTTP outcome for store failures.
  }
}

function bodyParserErrorType(err: unknown): string | undefined {
  if (err !== null && typeof err === "object" && "type" in err) {
    const type = (err as { type?: unknown }).type;
    return typeof type === "string" ? type : undefined;
  }
  return undefined;
}

export function wrapAsync(
  stage: string,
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
    // body-parser errors from the router's own express.json() (K1 envelope).
    const parserType = bodyParserErrorType(err);
    if (parserType === "entity.parse.failed") {
      sendAttestError(res, 400, "invalid_request");
      return;
    }
    if (parserType === "entity.too.large") {
      sendAttestError(res, 413, "payload_too_large");
      return;
    }
    const stage = readAttestStage(err);
    if (!stage) {
      next(err);
      return;
    }
    safeOnError(options?.onError, err, { stage });
    sendAttestError(res, 503, "attest_unavailable");
  };
}