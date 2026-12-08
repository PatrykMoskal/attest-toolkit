import type {
  ErrorRequestHandler,
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";

export type AttestErrorContext = { stage: string };

export type OnAttestError = (err: unknown, ctx: AttestErrorContext) => void;

export function attachAttestStage(err: unknown, stage: string): Error {
  const e = err instanceof Error ? err : new Error(String(err));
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
    const stage = readAttestStage(err);
    if (!stage) {
      next(err);
      return;
    }
    if (res.headersSent) {
      next(err);
      return;
    }
    safeOnError(options?.onError, err, { stage });
    res.status(503).json({ error: "attest_unavailable", reasons: [] });
  };
}