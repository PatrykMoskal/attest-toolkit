import { createNodeAppAttestHooks } from "@attest-toolkit/apple";
import { createAttestRouter } from "@attest-toolkit/middleware-express";
import { RedisAttestStore, RedisRateLimiter } from "@attest-toolkit/store-redis";
import express from "express";
import { Redis } from "ioredis";

const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379");
const app = express();
app.use(
  createAttestRouter({
    store: new RedisAttestStore(redis),
    rateLimit: new RedisRateLimiter(redis),
    config: {
      mode: "real",
      // Set only when every request arrives through exactly one proxy that overwrites X-Forwarded-For.
      trustProxy: 1,
      apple: { appIds: ["TEAMID.com.example.app"] },
    },
    appleHooks: createNodeAppAttestHooks(),
  }),
);
