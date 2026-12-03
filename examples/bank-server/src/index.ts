import { assertProdGuardrails, require } from "attest-core";
import {
  attest,
  createAttestRouter,
  type AttestRequest,
} from "attest-middleware-express";
import { MemoryAttestStore } from "attest-store-memory";
import express from "express";

const port = Number(process.env.PORT ?? 3001);
const env = process.env.NODE_ENV ?? "development";

const config = {
  mode: (process.env.ATTEST_MODE as "mock" | "real") ?? "mock",
  nonceTtlSec: 300,
  allowDevelopmentEnvironment: env !== "production",
  apple: {
    appIds: [process.env.APPLE_APP_ID ?? "TEAM.com.example.bank"],
    allowDevelopmentEnvironment: env !== "production",
  },
  google: {
    packageName: process.env.ANDROID_PACKAGE ?? "com.example.bank",
    cloudProjectNumber: process.env.GCP_PROJECT_NUMBER ?? "0",
  },
};

assertProdGuardrails(env, config);

const store = new MemoryAttestStore();
const deps = { store, config };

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
      verdict: ar.attest?.verdict,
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