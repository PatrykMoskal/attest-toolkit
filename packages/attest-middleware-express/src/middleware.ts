import {
  ATTEST_HEADERS,
  challengeExpiresAt,
  generateNonce,
  iosAttestBodySchema,
  type AttestStore,
  type ConsumeNonceResult,
  resolvePolicy,
  type PolicyAction,
  type PolicyInput,
  type ReasonCode,
  type Verdict,
} from "attest-core";
import { verifyIosAttestation } from "attest-apple";
import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
  Router,
} from "express";
import express from "express";
import type { AttestMiddlewareDeps, AttestRequest } from "./types.js";
import { InMemoryRateLimiter } from "./rate-limit.js";
import { createAttestErrorHandler, safeInvoke, wrapAsync } from "./async-errors.js";
import { resolveAttestSetup, type AttestSetup } from "./setup.js";
import { rejectionFor, sendAttestError } from "./responses.js";
import { applyPolicy, failVerdict, verifyAttestedRequest } from "./verify.js";

function nonceConsumeReason(
  consume: Exclude<ConsumeNonceResult, "ok">,
): ReasonCode {
  return consume === "unknown"
    ? "NONCE_UNKNOWN"
    : consume === "reused"
      ? "NONCE_REUSED"
      : "NONCE_EXPIRED";
}

/** O1: one event per request that reaches a policy decision. */
function emitVerdict(
  deps: AttestMiddlewareDeps,
  req: Request,
  startedAt: number,
  e: {
    platform: Verdict["platform"] | "unverified";
    action: PolicyAction;
    reasons: ReasonCode[];
    keyId?: string;
  },
): void {
  if (!deps.onVerdict) return;
  safeInvoke(deps.onVerdict, {
    route: req.baseUrl + (req.route?.path ?? req.path),
    platform: e.platform,
    action: e.action,
    reasons: [...e.reasons],
    ...(e.keyId !== undefined ? { keyId: e.keyId } : {}),
    latencyMs: performance.now() - startedAt,
  });
}

function eventPlatform(verdict: Verdict): Verdict["platform"] | "unverified" {
  return verdict.device === "unverified" ? "unverified" : verdict.platform;
}

export type CreateAttestRouterOptions = AttestMiddlewareDeps;

export function createAttestRouter(
  options: CreateAttestRouterOptions,
): Router {
  const setup = resolveAttestSetup(options);
  const router = express.Router();
  const rateLimit =
    options.rateLimit ??
    new InMemoryRateLimiter(120, 60_000);

  const onError = options.onError;

  router.get(
    "/attest/challenge",
    wrapAsync("challenge", async (req, res) => {
      const clientKey =
        (req.headers["x-forwarded-for"] as string) ??
        req.socket.remoteAddress ??
        "anon";
      if (!(await rateLimit.check(`challenge:${clientKey}`))) {
        sendAttestError(res, 429, "rate_limited");
        return;
      }
      const purpose = req.query.purpose ?? "assert";
      if (purpose !== "assert" && purpose !== "attest") {
        sendAttestError(res, 400, "invalid_request");
        return;
      }
      const nonce = generateNonce();
      const ttl = setup.config.nonceTtlSec;
      await options.store.putNonce(nonce, ttl, purpose);
      res.setHeader("Cache-Control", "no-store");
      res.json({
        nonce,
        expiresAt: challengeExpiresAt(ttl),
      });
    }),
  );

  router.post(
    "/attest",
    express.json({ limit: "64kb" }),
    wrapAsync("register", async (req, res) => {
      const startedAt = performance.now();
      const deny = (status: 403 | 409, error: "attest_denied" | "key_exists", reasons: ReasonCode[], keyId?: string) => {
        emitVerdict(options, req, startedAt, { platform: "ios", action: "deny", reasons, keyId });
        sendAttestError(res, status, error, reasons);
      };
      const apple = setup.apple;
      if (!apple) {
        sendAttestError(res, 501, "verifier_not_configured");
        return;
      }
      const parsed = iosAttestBodySchema.safeParse(req.body);
      if (!parsed.success) {
        sendAttestError(res, 400, "invalid_request");
        return;
      }
      const { keyId, attestation, nonce } = parsed.data;
      const consume = await options.store.consumeNonce(nonce, "attest");
      if (consume !== "ok") {
        deny(403, "attest_denied", [nonceConsumeReason(consume)], keyId);
        return;
      }
      const result = await verifyIosAttestation(
        apple.hooks,
        apple.config,
        { attestationB64: attestation, challenge: nonce, keyId },
      );
      if (!result.ok) {
        if ("error" in result) {
          safeInvoke(onError, result.error, { stage: "register", cause: "proof_rejected" });
        }
        deny(403, "attest_denied", [result.reason], keyId);
        return;
      }
      const created = await options.store.saveKey(keyId, {
        publicKey: result.publicKey,
        counter: 0,
        environment:
          result.environment === "development" ? "development" : "production",
        createdAt: Date.now(),
      });
      if (!created) {
        // K11: never overwrite a registered key.
        deny(409, "key_exists", [], keyId);
        return;
      }
      emitVerdict(options, req, startedAt, { platform: "ios", action: "allow", reasons: [], keyId });
      res.status(204).send();
    }),
  );

  router.use(createAttestErrorHandler({ onError }));

  return router;
}

export interface AttestOptions {
  /** A builder (`.build()` optional) or a plain PolicyConfig. Validated at construction. */
  policy: PolicyInput;
  /**
   * Max request body bytes captured for hashing; overrides
   * `config.bodyLimitBytes` for this route. Applied by `attest()` only (it
   * configures `rawBodyCapture`); no effect on `attestMiddleware()` alone.
   */
  bodyLimitBytes?: number;
}

const DEFAULT_BODY_LIMIT_BYTES = 102_400;

export function rawBodyCapture(options?: { limitBytes?: number }): RequestHandler {
  const limit = options?.limitBytes ?? DEFAULT_BODY_LIMIT_BYTES;
  if (!Number.isFinite(limit) || limit < 0) {
    throw new TypeError(
      `rawBodyCapture: limitBytes must be a finite number >= 0, got ${String(limit)}`,
    );
  }
  return (req, res, next) => {
    // Body already consumed by an upstream parser: leave attestRawBody unset so
    // attestMiddleware denies with HASH_MISMATCH instead of hanging.
    if (req.readableEnded) {
      next();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const cleanup = () => {
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
    };
    const onData = (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        cleanup();
        chunks.length = 0;
        req.pause();
        res.setHeader("Connection", "close");
        res.once("finish", () => req.destroy());
        sendAttestError(res, 413, "payload_too_large");
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      if (done) return;
      done = true;
      cleanup();
      (req as AttestRequest).attestRawBody = new Uint8Array(Buffer.concat(chunks));
      next();
    };
    const onError = (err: Error) => {
      if (done) return;
      done = true;
      cleanup();
      next(err);
    };
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  };
}

export function attestMiddleware(
  deps: AttestMiddlewareDeps,
  options: AttestOptions,
): RequestHandler {
  return verifyHandler(resolveAttestSetup(deps), deps, options);
}

function verifyHandler(
  setup: AttestSetup,
  deps: AttestMiddlewareDeps,
  options: AttestOptions,
): RequestHandler {
  const policy = resolvePolicy(options.policy);
  const onFailure = createAttestErrorHandler({ onError: deps.onError });
  const handler = wrapAsync("verify", async (req: Request, res: Response, next: NextFunction) => {
    const startedAt = performance.now();
    const ar = req as AttestRequest;
    const path = req.originalUrl || req.path;

    if (ar.attestRawBody === undefined) {
      const rawPlatform = req.headers[ATTEST_HEADERS.platform.toLowerCase()];
      const platform = Array.isArray(rawPlatform) ? rawPlatform[0] : rawPlatform;
      const verdict = failVerdict(platform ?? "ios", "HASH_MISMATCH");
      const policyAction = applyPolicy(verdict, policy);
      ar.attest = { verdict, policyAction, rawBody: new Uint8Array() };
      emitVerdict(deps, req, startedAt, {
        platform: eventPlatform(verdict),
        action: policyAction,
        reasons: verdict.reasons,
      });

      // HASH_MISMATCH is a hard reason: policy always denies.
      sendAttestError(
        res,
        403,
        "attest_denied",
        verdict.reasons,
        setup.config.debug ? verdict : undefined,
      );
      return;
    }

    const bodyBytes = ar.attestRawBody;

    const { verdict, proofError } = await verifyAttestedRequest(
      { ...setup, store: deps.store },
      {
        method: req.method,
        path,
        headers: req.headers as Record<string, string | string[] | undefined>,
        bodyBytes,
      },
    );

    if (proofError !== undefined) {
      safeInvoke(deps.onError, proofError, { stage: "verify", cause: "proof_rejected" });
    }
    const policyAction = applyPolicy(verdict, policy);
    ar.attest = { verdict, policyAction, rawBody: bodyBytes };
    emitVerdict(deps, req, startedAt, {
      platform: eventPlatform(verdict),
      action: policyAction,
      reasons: verdict.reasons,
      keyId: verdict.keyId,
    });

    // Fail closed (K2): only an explicit "allow" reaches the protected handler.
    if (policyAction === "allow") {
      next();
      return;
    }
    const rejection = rejectionFor(policyAction, verdict.reasons);
    sendAttestError(
      res,
      rejection.status,
      rejection.error,
      verdict.reasons,
      setup.config.debug ? verdict : undefined,
    );
  });
  // Handle verify-stage failures here so attest() stays a plain RequestHandler[]
  // and attestMiddleware() used on its own also answers 503.
  return (req, res, next) =>
    handler(req, res, (err?: unknown) =>
      err === undefined ? next() : onFailure(err, req, res, next),
    );
}

export function attest(
  deps: CreateAttestRouterOptions,
  options: AttestOptions,
): RequestHandler[] {
  const setup = resolveAttestSetup(deps);
  return [
    rawBodyCapture({
      limitBytes: options.bodyLimitBytes ?? setup.config.bodyLimitBytes,
    }),
    verifyHandler(setup, deps, options),
  ];
}