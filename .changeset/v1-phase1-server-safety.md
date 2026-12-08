---
"attest-core": major
"attest-middleware-express": major
---

1.0 phase 1 — server safety.
- S7: a store or dependency failure in any attest route gives 503 `attest_unavailable`. It never crashes the process and never reaches the protected handler. The new `onError(err, { stage })` option reports it.
- S8: attest() accepts a PolicyBuilder or a PolicyConfig, validates it at construction (resolvePolicy, policyConfigSchema), and calls next() only on "allow".
