import { createNodeAppAttestHooks } from "@attest-toolkit/apple";
import { require } from "@attest-toolkit/core";
import { attest, createAttestRouter } from "@attest-toolkit/middleware-express";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";

// Android also needs config.google and googleHooks: see Production checklist in docs/integration.md.
const deps = {
  store: new MemoryAttestStore(),
  config: { mode: "real" as const, apple: { appIds: ["TEAMID.com.example.app"] } },
  appleHooks: createNodeAppAttestHooks(),
};
const policy = require({ app: "genuine", device: ["strong", "standard"] }).onFail("step-up");

const app = express();
app.use(createAttestRouter(deps));
app.post("/transfer", ...attest(deps, { policy }), (req, res) => {
  res.json({ ok: true, amount: (req.body as { amount?: number }).amount });
});
app.listen(3000);
