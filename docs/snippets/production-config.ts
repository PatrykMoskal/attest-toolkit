import { createNodeAppAttestHooks } from "attest-apple";
import { createGoogleApiDecodeHooks } from "attest-google";
import { createAttestRouter } from "attest-middleware-express";
import { RedisAttestStore, RedisRateLimiter } from "attest-store-redis";
import { Redis } from "ioredis";

const redis = new Redis(process.env.REDIS_URL ?? "");
const packageName = "com.example.app";

export const router = createAttestRouter({
  store: new RedisAttestStore(redis),
  rateLimit: new RedisRateLimiter(redis),
  config: {
    mode: "real",
    trustProxy: 1,
    apple: { appIds: ["TEAMID.com.example.app"], allowedValidationCategories: [4] },
    google: { packageName, cloudProjectNumber: "123456789012" },
    rateLimits: { challengePerIpPerMinute: 120, registerPerIpPerMinute: 30 },
  },
  appleHooks: createNodeAppAttestHooks(),
  googleHooks: createGoogleApiDecodeHooks({
    credentials: JSON.parse(process.env.GOOGLE_CREDENTIALS_JSON ?? "{}") as object,
    packageName,
  }),
  onError: (err, ctx) => console.error("attest", ctx.stage, ctx.cause, err),
  onVerdict: (e) => console.info("attest", e.route, e.platform, e.action, e.reasons),
});
