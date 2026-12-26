import {
  challengeExpiresAt,
  generateNonce,
  iosAttestBodySchema,
  type ConsumeNonceResult,
  resolvePolicy,
  type PolicyAction,
  type PolicyInput,
  type ReasonCode,
  type Verdict,
} from "@attest-toolkit/core";
import type { NextFunction, Request, RequestHandler, Response, Router } from "express";
import { createHash } from "node:crypto";
import express from "express";
import type { AttestMiddlewareDeps, AttestRequest, RateLimiter } from "./types.js";
import {
  clientIp,
  compileTrust,
  createProxyWarner,
  InMemoryRateLimiter,
  rateLimitIpKey,
} from "./rate-limit.js";
import { createAttestErrorHandler, safeInvoke, wrapAsync } from "./async-errors.js";
import { resolveAttestSetup, type AttestSetup } from "./setup.js";
import { rejectionFor, sendAttestError } from "./responses.js";
import {
  applyPolicy,
  failVerdict,
  loadApple,
  unverifiedRouting,
  verifyAttestedRequest,
} from "./verify.js";
import { DEFAULT_BODY_TIMEOUT_MS, platformHeader, rawBodyCapture } from "./body.js";

export { rawBodyCapture } from "./body.js";

// S11: report each missing verifier once per deps object. Unknown header values
// share one slot so clients cannot grow these sets.
const reportedUnconfigured = new WeakMap<object, Set<string>>();

function reportUnconfigured(deps: AttestMiddlewareDeps, platform: string): void {
  const slot = platform === "ios" || platform === "android" ? platform : "other";
  let reported = reportedUnconfigured.get(deps);
  if (!reported) reportedUnconfigured.set(deps, (reported = new Set()));
  if (reported.has(slot)) return;
  reported.add(slot);
  safeInvoke(deps.onError, new Error(`verifier_not_configured: ${platform.slice(0, 64)}`), {
    stage: "verify",
    cause: "verifier_not_configured",
  });
}

/** K7: after allow, a JSON body the app has not parsed is parsed from the captured bytes. */
function populateJsonBody(req: Request): boolean {
  const ar = req as AttestRequest & { _body?: boolean };
  if (ar.attestRawBody === undefined || ar._body || !req.is("application/json")) {
    return true;
  }
  const text = Buffer.from(ar.attestRawBody).toString("utf8");
  try {
    const parsed: unknown = text.trim() === "" ? {} : JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) return false;
    req.body = parsed;
  } catch {
    return false;
  }
  ar._body = true;
  return true;
}

function nonceConsumeReason(consume: Exclude<ConsumeNonceResult, "ok">): ReasonCode {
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
    route: req.baseUrl + ((req.route as { path?: string } | undefined)?.path ?? req.path),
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

export function createAttestRouter(options: CreateAttestRouterOptions): Router {
  const setup = resolveAttestSetup(options);
  const router = express.Router();
  const rateLimit = options.rateLimit ?? new InMemoryRateLimiter();
  const limits = setup.config.rateLimits;
  const trust = compileTrust(setup.config.trustProxy);

  const onError = options.onError;
  const warnProxy = createProxyWarner(setup.config.trustProxy, onError);

  router.get(
    "/attest/challenge",
    wrapAsync("challenge", async (req, res) => {
      warnProxy(req, "challenge");
      const ip = rateLimitIpKey(clientIp(req, trust));
      if (!(await rateLimit.hit(`challenge:ip:${ip}`, limits.challengePerIpPerMinute, 60))) {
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
    // The IP limit runs before the JSON parser so unparseable or oversize
    // bodies count too. The 501 check stays first.
    wrapAsync("register", async (req, res, next) => {
      if (!setup.apple) {
        reportUnconfigured(options, "ios");
        sendAttestError(res, 501, "verifier_not_configured");
        return;
      }
      warnProxy(req, "register");
      const ip = rateLimitIpKey(clientIp(req, trust));
      if (!(await rateLimit.hit(`register:ip:${ip}`, limits.registerPerIpPerMinute, 60))) {
        sendAttestError(res, 429, "rate_limited");
        return;
      }
      next();
    }),
    express.json({ limit: "64kb" }),
    wrapAsync("register", async (req, res) => {
      const startedAt = performance.now();
      const deny = (
        status: 403 | 409,
        error: "attest_denied" | "key_exists",
        reasons: ReasonCode[],
        keyId?: string,
      ) => {
        emitVerdict(options, req, startedAt, { platform: "ios", action: "deny", reasons, keyId });
        sendAttestError(res, status, error, reasons);
      };
      const apple = setup.apple;
      if (!apple) {
        reportUnconfigured(options, "ios");
        sendAttestError(res, 501, "verifier_not_configured");
        return;
      }
      const parsed = iosAttestBodySchema.safeParse(req.body);
      if (!parsed.success) {
        sendAttestError(res, 400, "invalid_request");
        return;
      }
      const { keyId, attestation, nonce } = parsed.data;
      if (
        !(await rateLimit.hit(
          `register:key:${createHash("sha256").update(keyId).digest("hex")}`,
          limits.registerPerKeyIdPerHour,
          3600,
        ))
      ) {
        sendAttestError(res, 429, "rate_limited");
        return;
      }
      const consume = await options.store.consumeNonce(nonce, "attest");
      if (consume !== "ok") {
        deny(403, "attest_denied", [nonceConsumeReason(consume)], keyId);
        return;
      }
      const result = await (
        await loadApple()
      ).verifyIosAttestation(apple.hooks, apple.config, {
        attestationB64: attestation,
        challenge: nonce,
        keyId,
      });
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
        environment: result.environment === "development" ? "development" : "production",
        ...(result.validationCategory !== undefined
          ? { validationCategory: result.validationCategory }
          : {}),
        createdAt: Date.now(),
      });
      if (!created) {
        // K11: never overwrite a registered key.
        deny(409, "key_exists", [], keyId);
        return;
      }
      emitVerdict(options, req, startedAt, {
        platform: "ios",
        action: "allow",
        reasons: [],
        keyId,
      });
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
  /** Time allowed for the whole request body to arrive (408 after). Default 10_000. `attest()` only. */
  bodyTimeoutMs?: number;
}

export function attestMiddleware(
  deps: AttestMiddlewareDeps,
  options: AttestOptions,
): RequestHandler {
  return verifyHandler(resolveAttestSetup(deps), deps, options);
}

// One default limiter per deps object, so every attest() route shares the verify bucket.
const defaultLimiters = new WeakMap<object, InMemoryRateLimiter>();
function sharedLimiter(deps: AttestMiddlewareDeps): RateLimiter {
  if (deps.rateLimit) return deps.rateLimit;
  let l = defaultLimiters.get(deps);
  if (!l) defaultLimiters.set(deps, (l = new InMemoryRateLimiter()));
  return l;
}

function verifyHandler(
  setup: AttestSetup,
  deps: AttestMiddlewareDeps,
  options: AttestOptions,
): RequestHandler {
  const policy = resolvePolicy(options.policy);
  const onFailure = createAttestErrorHandler({ onError: deps.onError });
  const verifyLimit = setup.config.rateLimits.verifyPerIpPerMinute;
  const trust = compileTrust(setup.config.trustProxy);
  const warnProxy = createProxyWarner(setup.config.trustProxy, deps.onError);
  const rateLimit = verifyLimit === undefined ? undefined : sharedLimiter(deps);
  const handler = wrapAsync("verify", async (req: Request, res: Response, next: NextFunction) => {
    const startedAt = performance.now();
    const ar = req as AttestRequest;
    const path = req.originalUrl || req.path;

    // I9: only requests that reach a verifier count; unverified routing costs nothing.
    if (rateLimit && verifyLimit !== undefined && unverifiedRouting(setup, req.headers) === null) {
      warnProxy(req, "verify");
      const ip = rateLimitIpKey(clientIp(req, trust));
      if (!(await rateLimit.hit(`verify:ip:${ip}`, verifyLimit, 60))) {
        sendAttestError(res, 429, "rate_limited");
        return;
      }
    }

    // A proof without captured bytes cannot be bound (an upstream parser ate
    // the body). K6: without a proof there is nothing to bind.
    if (ar.attestRawBody === undefined && unverifiedRouting(setup, req.headers) === null) {
      const verdict = failVerdict(platformHeader(req) ?? "ios", "HASH_MISMATCH");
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

    const bodyBytes = ar.attestRawBody ?? new Uint8Array();

    const { verdict, proofError, unconfiguredPlatform } = await verifyAttestedRequest(
      { ...setup, store: deps.store },
      {
        method: req.method,
        path,
        headers: req.headers,
        bodyBytes,
      },
    );

    if (unconfiguredPlatform !== undefined) {
      reportUnconfigured(deps, unconfiguredPlatform);
    }
    if (proofError !== undefined) {
      safeInvoke(deps.onError, proofError, { stage: "verify", cause: "proof_rejected" });
    }
    const policyAction = applyPolicy(verdict, policy);
    ar.attest = { verdict, policyAction, rawBody: bodyBytes };
    // An invalid JSON body answers 400 with no verdict event (no decision was served).
    if (policyAction === "allow" && !populateJsonBody(req)) {
      sendAttestError(res, 400, "invalid_request");
      return;
    }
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

export function attest(deps: CreateAttestRouterOptions, options: AttestOptions): RequestHandler[] {
  const setup = resolveAttestSetup(deps);
  return [
    rawBodyCapture({
      limitBytes: options.bodyLimitBytes ?? setup.config.bodyLimitBytes,
      timeoutMs: options.bodyTimeoutMs ?? DEFAULT_BODY_TIMEOUT_MS,
      onError: deps.onError,
      skipCapture: (req) => unverifiedRouting(setup, req.headers) !== null,
    }),
    verifyHandler(setup, deps, options),
  ];
}
