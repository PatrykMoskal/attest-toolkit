import { createNodeAppAttestHooks } from "attest-apple";
import { createAttestRouter } from "attest-middleware-express";
import { RedisAttestStore, RedisRateLimiter } from "attest-store-redis";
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
      trustProxy: 1, // behind one load balancer; see trust-proxy
      apple: { appIds: ["TEAMID.com.example.app"] },
    },
    appleHooks: createNodeAppAttestHooks(),
  }),
);
