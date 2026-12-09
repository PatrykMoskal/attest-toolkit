import { Redis } from "ioredis";
import { afterAll, describe } from "vitest";
import { runRateLimiterContract } from "../../../test-support/rate-limiter-contract.js";
import { RedisRateLimiter } from "./rate-limit.js";

// Needs a live Redis: REDIS_URL=redis://localhost:6379. The CI redis job runs it.
const url = process.env.REDIS_URL;

describe.skipIf(!url)("RedisRateLimiter (integration)", () => {
  const redis = url ? new Redis(url) : (undefined as unknown as Redis);
  afterAll(async () => {
    await redis?.quit();
  });

  runRateLimiterContract("redis", async () => ({
    limiter: new RedisRateLimiter(redis, {
      prefix: `attest-test:${Date.now()}:${Math.random()}:`,
    }),
    close: async () => {},
  }));
});
