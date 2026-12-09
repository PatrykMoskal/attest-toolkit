import { createNodeAppAttestHooks } from "attest-apple";
import { isDevEnvironment, require, type AttestServerConfig } from "attest-core";
import {
  attest,
  createAttestRouter,
  type AttestRequest,
} from "attest-middleware-express";
import { MemoryAttestStore } from "attest-store-memory";
import express from "express";

const port = Number(process.env.PORT ?? 3001);
const devEnvironment = isDevEnvironment(process.env.NODE_ENV);

const config: AttestServerConfig = {
  mode: (process.env.ATTEST_MODE as "mock" | "real") ?? "mock",
  nonceTtlSec: 300,
  apple: {
    appIds: [process.env.APPLE_APP_ID ?? "TEAM.com.example.bank"],
    allowDevelopmentEnvironment: devEnvironment,
    // Dev-signed builds report Apple validation category 3; never allow 3 in production.
    allowedValidationCategories: devEnvironment ? [3, 4] : [4],
  },
  google: {
    packageName: process.env.ANDROID_PACKAGE ?? "com.example.bank",
    cloudProjectNumber: process.env.GCP_PROJECT_NUMBER ?? "0",
  },
};

// createAttestRouter() and attest() run the production guardrails.

const store = new MemoryAttestStore();
// Real mode needs a verifier (S10); the Android decoder arrives with A8.
const deps = {
  store,
  config,
  appleHooks: config.mode === "real" ? createNodeAppAttestHooks() : undefined,
};

const policy = require({ app: "genuine", device: ["strong", "standard"] })
  .onUnverified("deny")
  .onFail("step-up")
  .build();

const app = express();
app.use(createAttestRouter(deps));

app.post(
  "/transfer",
  ...attest(deps, { policy }),
  (req, res) => {
    const ar = req as AttestRequest;
    res.json({
      status: "ok",
      policyAction: ar.attest?.policyAction,
    });
  },
);

app.get("/health", (_req, res) => res.json({ ok: true }));

const server = app.listen(port, () => {
  console.log(`bank-server listening on :${port} (attest mode=${config.mode})`);
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `Port ${port} is already in use. Stop the other process or set PORT.`,
    );
  } else {
    console.error(err);
  }
  process.exit(1);
});