---
"attest-core": major
"attest-middleware-express": major
---

1.0 phase 1 — server safety.
- S7: a store or dependency failure in any attest route gives 503 `attest_unavailable`. It never crashes the process and never reaches the protected handler. The new `onError(err, { stage })` option reports it.
- S8: attest() accepts a PolicyBuilder or a PolicyConfig, validates it at construction (resolvePolicy, policyConfigSchema), and calls next() only on "allow".
- S9: mock mode requires ATTEST_ALLOW_MOCK=1 and NODE_ENV in {development,test,sit}. Any other NODE_ENV (including unset) is production and rejects mock, both dev-environment flags, and the new `debug` flag. The guardrail runs in createAttestRouter, attest() and attestMiddleware(). BREAKING: validateProdGuardrails/assertProdGuardrails take an env record instead of a NODE_ENV string.
