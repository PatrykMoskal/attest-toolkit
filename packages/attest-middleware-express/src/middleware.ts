import {
  ATTEST_HEADERS,
  assertProdGuardrails,
  challengeExpiresAt,
  generateNonce,
  iosAttestBodySchema,
  type AttestStore,
  type ConsumeNonceResult,
  type PolicyConfig,
  type ReasonCode,
} from "attest-core";
import { verifyIosAttestation, type AppleVerifyHooks } from "attest-apple";
import type { GoogleDecodeHooks, GoogleVerifierConfig } from "attest-google";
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
import { appleVerifierConfig } from "./apple-config.js";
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

export interface CreateAttestRouterOptions extends AttestMiddlewareDeps {
  appleHooks?: AppleVerifyHooks;
  googleHooks?: GoogleDecodeHooks;
  googleConfig?: GoogleVerifierConfig;
}

export function createAttestRouter(
  options: CreateAttestRouterOptions,
): Router {
  assertProdGuardrails(process.env.NODE_ENV, options.config);
  const router = express.Router();
  const rateLimit =
    options.rateLimit ??
    new InMemoryRateLimiter(120, 60_000);

  router.get("/attest/challenge", async (req, res) => {
    const clientKey =
      (req.headers["x-forwarded-for"] as string) ??
      req.socket.remoteAddress ??
      "anon";
    if (!(await rateLimit.check(`challenge:${clientKey}`))) {
      res.status(429).json({ error: "rate_limited" });
      return;
    }
    const nonce = generateNonce();
    const ttl = options.config.nonceTtlSec;
    await options.store.putNonce(nonce, ttl);
    res.json({
      nonce,
      expiresAt: challengeExpiresAt(ttl),
    });
  });

  router.post("/attest", async (req, res) => {
    if (!options.appleHooks) {
      res.status(501).json({ error: "ios_attest_not_configured" });
      return;
    }
    const parsed = iosAttestBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body" });
      return;
    }
    const { keyId, attestation, nonce } = parsed.data;
    const consume = await options.store.consumeNonce(nonce);
    if (consume !== "ok") {
      res.status(401).json({ reason: nonceConsumeReason(consume) });
      return;
    }
    const result = await verifyIosAttestation(
      options.appleHooks,
      appleVerifierConfig(options.config),
      { attestationB64: attestation, challenge: nonce, keyId },
    );
    if (!result.ok) {
      res.status(401).json({ reason: result.reason });
      return;
    }
    await options.store.saveKey(keyId, result.publicKey, 0);
    res.status(204).send();
  });

  return router;
}

export interface AttestOptions {
  policy: PolicyConfig;
}

export function rawBodyCapture(): RequestHandler {
  return (req, res, next) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const buf = Buffer.concat(chunks);
      (req as AttestRequest).attestRawBody = new Uint8Array(buf);
      next();
    });
    req.on("error", next);
  };
}

export function attestMiddleware(
  deps: CreateAttestRouterOptions,
  options: AttestOptions,
): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const ar = req as AttestRequest;
    const path = req.originalUrl || req.path;

    if (ar.attestRawBody === undefined) {
      const rawPlatform = req.headers[ATTEST_HEADERS.platform.toLowerCase()];
      const platform = Array.isArray(rawPlatform) ? rawPlatform[0] : rawPlatform;
      const verdict = failVerdict(platform ?? "ios", "HASH_MISMATCH");
      const policyAction = applyPolicy(verdict, options.policy);
      ar.attest = { verdict, policyAction, rawBody: new Uint8Array() };

      if (policyAction === "deny") {
        res.status(403).json({
          error: "attest_denied",
          reasons: verdict.reasons,
          verdict,
        });
        return;
      }
      if (policyAction === "step-up") {
        res.status(428).json({
          error: "attest_step_up",
          reasons: verdict.reasons,
          verdict,
        });
        return;
      }
      next();
      return;
    }

    const bodyBytes = ar.attestRawBody;

    const { verdict } = await verifyAttestedRequest(
      {
        store: deps.store,
        config: deps.config,
        appleHooks: deps.appleHooks,
        googleHooks: deps.googleHooks,
        googleConfig: deps.googleConfig,
      },
      {
        method: req.method,
        path,
        headers: req.headers as Record<string, string | string[] | undefined>,
        bodyBytes,
      },
    );

    const policyAction = applyPolicy(verdict, options.policy);
    ar.attest = { verdict, policyAction, rawBody: bodyBytes };

    if (policyAction === "deny") {
      res.status(403).json({
        error: "attest_denied",
        reasons: verdict.reasons,
        verdict,
      });
      return;
    }
    if (policyAction === "step-up") {
      res.status(428).json({
        error: "attest_step_up",
        reasons: verdict.reasons,
        verdict,
      });
      return;
    }
    next();
  };
}

export function attest(
  deps: CreateAttestRouterOptions,
  options: AttestOptions,
): RequestHandler[] {
  return [rawBodyCapture(), attestMiddleware(deps, options)];
}