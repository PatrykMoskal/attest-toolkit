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
const deviceLevelSchema = z.enum([
  "strong",
  "standard",
  "basic",
  "none",
  "unverified",
]);

export const policyActionSchema = z.enum(["allow", "step-up", "deny"]);

export const policyConfigSchema = z
  .object({
    requirements: z
      .object({
        app: appLevelSchema.optional(),
        device: z.array(deviceLevelSchema).optional(),
        trusted: z.boolean().optional(),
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
  reasons: z.array(reasonCodeSchema),
  keyId: z.string().optional(),
  raw: z.unknown(),
});

export const challengeResponseSchema = z.object({
  nonce: z.string().min(1),
  expiresAt: z.string().datetime(),
});

export const attestServerConfigSchema = z.object({
  mode: z.enum(["mock", "real"]),
  nonceTtlSec: z.number().int().positive().default(300),
  allowDevelopmentEnvironment: z.boolean().default(false),
  debug: z.boolean().default(false),
  apple: z
    .object({
      appIds: z.array(z.string()),
      allowDevelopmentEnvironment: z.boolean().default(false),
    })
    .optional(),
  google: z
    .object({
      packageName: z.string(),
      cloudProjectNumber: z.string(),
    })
    .optional(),
});

export const iosAttestBodySchema = z.object({
  keyId: z.string(),
  attestation: z.string(),
  nonce: z.string(),
});