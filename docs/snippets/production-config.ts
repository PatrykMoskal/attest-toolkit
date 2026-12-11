import { createNodeAppAttestHooks } from "@attest-toolkit/apple";
import { createGoogleApiDecodeHooks } from "@attest-toolkit/google";
import { createAttestRouter } from "@attest-toolkit/middleware-express";
import { RedisAttestStore, RedisRateLimiter } from "@attest-toolkit/store-redis";
import { Redis } from "ioredis";

const redis = new Redis(process.env.REDIS_URL ?? "");
const packageName = "com.example.app";

function googleCredentials(): object {
  try {
    return JSON.parse(process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON ?? "") as object;
  } catch {
    // Never echo the parse error: it can contain the secret.
    throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON is not valid JSON");
  }
}

export const router = createAttestRouter({
  store: new RedisAttestStore(redis),
  rateLimit: new RedisRateLimiter(redis),
  config: {
    mode: "real",
    // Set only when every request arrives through exactly one proxy that overwrites X-Forwarded-For.
    trustProxy: 1,
    apple: { appIds: ["TEAMID.com.example.app"], allowedValidationCategories: [4] },
    google: { packageName, cloudProjectNumber: "123456789012" },
    rateLimits: { challengePerIpPerMinute: 120, registerPerIpPerMinute: 30 },
  },
  appleHooks: createNodeAppAttestHooks(),
  googleHooks: createGoogleApiDecodeHooks({
    credentials: googleCredentials(),
    packageName,
  }),
  // Log the stage and cause only: err can carry tokens.
  onError: (_err, ctx) => console.error("attest", ctx.stage, ctx.cause),
  onVerdict: (e) => console.info("attest", e.route, e.platform, e.action, e.reasons),
});
