import { createNodeAppAttestHooks } from "@attest-toolkit/apple";
import { createAttestRouter } from "@attest-toolkit/middleware-express";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";

const app = express();
// Behind one reverse proxy. The rate limiter reads the client IP from X-Forwarded-For.
app.use(
  createAttestRouter({
    store: new MemoryAttestStore(),
    config: { mode: "real", trustProxy: 1, apple: { appIds: ["TEAMID.com.example.app"] } },
    appleHooks: createNodeAppAttestHooks(),
  }),
);
