import { z } from "zod";

const reasonCodeSchema = z.enum([
  "NONCE_UNKNOWN",
  "NONCE_REUSED",
  "NONCE_EXPIRED",
  "HASH_MISMATCH",
  "SIGNATURE_INVALID",
  "COUNTER_REGRESSED",
  "KEY_UNKNOWN",
  "APP_UNRECOGNIZED",
  "DEVICE_INTEGRITY_LOW",
  "TOKEN_EXPIRED",
  "ENVIRONMENT_MISMATCH",
  "UNSUPPORTED_DEVICE",
]);

const appLevelSchema = z.enum(["genuine", "unrecognized", "unknown"]);
const deviceLevelSchema = z.enum(["strong", "standard", "basic", "none", "unverified"]);

export const policyActionSchema = z.enum(["allow", "step-up", "deny"]);

export const policyConfigSchema = z
  .object({
    requirements: z
      .object({
        app: appLevelSchema.optional(),
        device: z.array(deviceLevelSchema).optional(),
      })
      .strict(),
    onUnverified: policyActionSchema,
    onFail: policyActionSchema,
  })
  .strict();

export const verdictSchema = z.object({
  trusted: z.boolean(),
  platform: z.enum(["ios", "android"]),
  app: appLevelSchema,
  device: deviceLevelSchema,
  risk: z.enum(["low", "medium", "high"]),
  // Bounded so zod rejects an oversized array once instead of one issue per element (GHSA-mrhx-c7xc-m3w5).
  reasons: z.array(reasonCodeSchema).max(reasonCodeSchema.options.length),
  keyId: z.string().optional(),
  raw: z.unknown(),
});

export const challengeResponseSchema = z.object({
  nonce: z.string().min(1),
  expiresAt: z.iso.datetime(),
});

const appleConfigSchema = z
  .object({
    teamId: z
      .string()
      .regex(/^[^.]+$/, "teamId must not contain a dot")
      .optional(),
    bundleId: z.string().min(1).optional(),
    /** Full app IDs, `TEAMID.bundle.id`. Each is tried on an appId mismatch. */
    appIds: z.array(z.string().regex(/^[^.]+\..+$/, "expected TEAMID.bundle.id")).default([]),
    allowDevelopmentEnvironment: z.boolean().default(false),
    /** Apple validation categories accepted (A5). 4 = App Store; 2 = TestFlight. */
    allowedValidationCategories: z
      .array(z.number().int().min(0).max(4294967295))
      .min(1)
      .default([4]),
  })
  .strict()
  .superRefine((apple, ctx) => {
    if ((apple.teamId === undefined) !== (apple.bundleId === undefined)) {
      ctx.addIssue({
        code: "custom",
        message: "teamId and bundleId must be set together",
      });
    }
    if (apple.teamId === undefined && apple.appIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "needs teamId + bundleId or at least one appIds entry",
      });
    }
  })
  .transform(({ teamId, bundleId, appIds, ...rest }) => ({
    appIds: [...new Set([...(teamId && bundleId ? [`${teamId}.${bundleId}`] : []), ...appIds])],
    ...rest,
  }));

/** K12: the single source of server configuration. */
export const attestServerConfigSchema = z
  .object({
    mode: z.enum(["mock", "real"]),
    nonceTtlSec: z.number().int().min(10).max(600).default(300),
    apple: appleConfigSchema.optional(),
    google: z
      .object({
        packageName: z.string().min(1),
        cloudProjectNumber: z.string().regex(/^\d+$/, "expected digits"),
        /** Reject tokens older than this many seconds (A7). Future skew is fixed at 10 s. */
        maxTokenAgeSec: z.number().int().min(1).max(600).default(60),
      })
      .strict()
      .optional(),
    bodyLimitBytes: z.number().int().min(0).default(102_400),
    /** Echo the verdict in error responses. Rejected by the production guardrail. */
    debug: z.boolean().default(false),
    /** Used by the rate limiter (M3). Same meaning as Express `trust proxy`. */
    trustProxy: z.union([z.boolean(), z.number().int().min(0), z.string().min(1)]).default(false),
    /** R10: per-client request limits. Fixed windows (1 minute, 1 minute, 1 hour). */
    rateLimits: z
      .object({
        challengePerIpPerMinute: z.number().int().min(1).default(120),
        registerPerIpPerMinute: z.number().int().min(1).default(30),
        registerPerKeyIdPerHour: z.number().int().min(1).default(10),
        /** I9: per-IP limit on protected-route verification. No default: unset means no limit. */
        verifyPerIpPerMinute: z.number().int().min(1).optional(),
      })
      .strict()
      .prefault({}),
  })
  .strict();

export const iosAttestBodySchema = z.object({
  // App Attest keyIds are base64 of a SHA-256 (44 chars). Bounded at 64 so the
  // rate limiter never sees an unbounded key.
  keyId: z.string().regex(/^[A-Za-z0-9+/=_-]{1,64}$/),
  attestation: z.string(),
  nonce: z.string(),
});
