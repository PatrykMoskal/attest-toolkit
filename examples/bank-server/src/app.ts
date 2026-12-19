import { createNodeAppAttestHooks } from "@attest-toolkit/apple";
import {
  ATTEST_HEADERS,
  isDevEnvironment,
  require,
  type AttestServerConfig,
} from "@attest-toolkit/core";
import { createGoogleApiDecodeHooks } from "@attest-toolkit/google";
import { attest, createAttestRouter } from "@attest-toolkit/middleware-express";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import { RedisAttestStore, RedisRateLimiter } from "@attest-toolkit/store-redis";
import { accessSync, constants, statSync } from "node:fs";
import express, { type RequestHandler } from "express";
import { Redis } from "ioredis";
import { recordAppleHooks, recordGoogleHooks } from "./recording.js";

function validationCategories(value: string | undefined): number[] | undefined {
  if (!value) return undefined;
  const list = value.split(",").map((part) => part.trim());
  if (!list.every((part) => /^\d+$/.test(part))) {
    throw new Error("APPLE_VALIDATION_CATEGORIES must be comma-separated integers");
  }
  return list.map(Number);
}

export function createBankServer(env: Readonly<Record<string, string | undefined>>) {
  const mode: "mock" | "real" = env.ATTEST_MODE === "mock" ? "mock" : "real";
  const dev = isDevEnvironment(env.NODE_ENV);
  const trustProxy = env.TRUST_PROXY
    ? /^\d+$/.test(env.TRUST_PROXY)
      ? Number(env.TRUST_PROXY)
      : env.TRUST_PROXY === "true" || env.TRUST_PROXY === "false"
        ? env.TRUST_PROXY === "true"
        : env.TRUST_PROXY
    : undefined;
  const config: AttestServerConfig = { mode, nonceTtlSec: 300 };
  if (trustProxy !== undefined) config.trustProxy = trustProxy;
  const deps: Parameters<typeof createAttestRouter>[0] = {
    store: new MemoryAttestStore(),
    config,
    // Log the stage and cause only: never request data.
    onError: (_err, ctx) => console.error("attest", ctx.stage, ctx.cause),
  };

  // A platform is configured only when its env is set (mock mode always has Apple).
  const appleId = env.APPLE_APP_ID ?? (mode === "mock" ? "TEAM123456.com.bankhost" : undefined);
  if (appleId) {
    config.apple = {
      appIds: [appleId],
      allowDevelopmentEnvironment: dev,
      // Dev-signed builds report validation category 3; never allow 3 in production.
      // APPLE_VALIDATION_CATEGORIES (for example "2,4" for TestFlight) overrides the default.
      allowedValidationCategories:
        validationCategories(env.APPLE_VALIDATION_CATEGORIES) ?? (dev ? [3, 4] : [4]),
    };
    if (mode === "real") deps.appleHooks = createNodeAppAttestHooks();
  }
  const { ANDROID_PACKAGE: packageName, GCP_PROJECT_NUMBER: project } = env;
  if (packageName && project && env.GOOGLE_APPLICATION_CREDENTIALS_JSON) {
    let credentials: object;
    try {
      credentials = JSON.parse(env.GOOGLE_APPLICATION_CREDENTIALS_JSON) as object;
    } catch {
      // Never echo the value: it is a secret.
      throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON is not valid JSON");
    }
    config.google = { packageName, cloudProjectNumber: project };
    deps.googleHooks = createGoogleApiDecodeHooks({ credentials, packageName });
  }

  // B6: development-only verifier recording. Never echo the path.
  const sideloadFlag = env.DEMO_ALLOW_SIDELOAD;
  if (sideloadFlag !== undefined && sideloadFlag !== "" && sideloadFlag !== "1") {
    throw new Error("DEMO_ALLOW_SIDELOAD must be 1 or unset");
  }
  const sideload = sideloadFlag === "1";
  if (sideload && !dev) {
    throw new Error("DEMO_ALLOW_SIDELOAD is development-only");
  }

  const recordDir = env.ATTEST_RECORD_DIR;
  let recording = false;
  if (recordDir) {
    if (!dev) throw new Error("ATTEST_RECORD_DIR is development-only");
    if (mode === "real" && (deps.appleHooks || deps.googleHooks)) {
      assertWritableDir(recordDir);
      if (deps.appleHooks) deps.appleHooks = recordAppleHooks(deps.appleHooks, recordDir);
      if (deps.googleHooks) deps.googleHooks = recordGoogleHooks(deps.googleHooks, recordDir);
    }
    recording =
      mode === "real" && (deps.appleHooks !== undefined || deps.googleHooks !== undefined);
    if (!recording) {
      console.error(
        "ATTEST_RECORD_DIR: no real-mode verifier is configured, so nothing is recorded",
      );
    }
  }

  let redis: Redis | undefined;
  if (env.REDIS_URL) {
    redis = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      commandTimeout: 2000,
    });
    // Each request surfaces the failure as 503. Never log the error: it can contain the password.
    redis.on("error", () => console.error("redis unavailable"));
    redis.connect().catch(() => {});
    deps.store = new RedisAttestStore(redis);
    deps.rateLimit = new RedisRateLimiter(redis);
  }

  const strict = require({ app: "genuine", device: ["strong", "standard"] })
    .onUnverified("step-up")
    .onFail("step-up")
    .build();
  // The sideload switch relaxes the app requirement for Android verdicts only.
  const androidPolicy = sideload
    ? require({ device: ["strong", "standard"] })
        .onUnverified("step-up")
        .onFail("step-up")
        .build()
    : strict;

  const app = express();
  if (trustProxy !== undefined) app.set("trust proxy", trustProxy);
  app.use(createAttestRouter(deps));
  if (dev) {
    // D2: development-only echo of what arrived, for the bank-host wire-parity check.
    // A regex path, so it works on Express 4 and 5.
    app.post(/^\/debug\/wire\//, express.raw({ type: () => true, limit: "64kb" }), (req, res) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      res.json({
        path: req.originalUrl,
        bodyB64: bytes.toString("base64"),
        contentType: req.get("content-type") ?? null,
      });
    });
  }
  const transfer: RequestHandler = (req, res) => {
    res.json({ status: "ok", amount: (req.body as { amount?: number } | undefined)?.amount });
  };
  if (sideload) {
    // Exact match, as the middleware routes platforms: anything else takes the strict route.
    app.post(
      "/transfer",
      (req, _res, next) =>
        next(req.get(ATTEST_HEADERS.platform) === "android" ? undefined : "route"),
      ...attest(deps, { policy: androidPolicy }),
      transfer,
    );
  }
  app.post("/transfer", ...attest(deps, { policy: strict }), transfer);
  app.get("/health", (_req, res) => res.json({ ok: true }));

  return {
    app,
    mode,
    config,
    trustProxy,
    recording,
    sideload,
    async close() {
      if (redis?.status === "ready") await redis.quit().catch(() => redis.disconnect());
      else redis?.disconnect();
    },
  };
}

/** Fails at startup, not on the first request, so `recording=on` means files can be written. Never echoes the path. */
function assertWritableDir(dir: string): void {
  try {
    if (!statSync(dir).isDirectory()) throw new Error("not a directory");
    accessSync(dir, constants.W_OK);
  } catch {
    throw new Error("ATTEST_RECORD_DIR is not a writable directory");
  }
}

/** The startup log line: effective mode, trust proxy and recording state. Never the record path. */
export function startupLine(
  port: number,
  bank: {
    mode: "mock" | "real";
    trustProxy: boolean | number | string | undefined;
    recording: boolean;
    sideload?: boolean;
  },
): string {
  const trust = bank.trustProxy === undefined ? "off" : String(bank.trustProxy);
  const appAny = bank.sideload ? ", app=any" : "";
  return `bank-server listening on :${port} (attest mode=${bank.mode}, trust proxy=${trust}, recording=${bank.recording ? "on" : "off"}${appAny})`;
}
