import { Redis } from "ioredis";
import { afterAll, describe } from "vitest";
import { runStoreContract } from "../../../test-support/store-contract.js";
import { RedisAttestStore } from "./redis-store.js";

// Needs a live Redis: REDIS_URL=redis://localhost:6379. The CI redis job runs it.
const url = process.env.REDIS_URL;

describe.skipIf(!url)("RedisAttestStore (integration)", () => {
  const redis = url ? new Redis(url) : (undefined as unknown as Redis);
  afterAll(async () => {
    await redis?.quit();
  });

  runStoreContract("redis", async () => ({
    store: new RedisAttestStore(redis, {
      prefix: `attest-test:${Date.now()}:${Math.random()}:`,
    }),
    close: async () => {},
  }));
});
