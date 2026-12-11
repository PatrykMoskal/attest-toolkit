---
"@attest-toolkit/core": major
"@attest-toolkit/middleware-express": major
---

1.0 phase 1 — server safety.
- S7: a store or dependency failure in any attest route gives 503 `attest_unavailable`. It never crashes the process and never reaches the protected handler. The new `onError(err, { stage })` option reports it.
- S8: attest() accepts a PolicyBuilder or a PolicyConfig, validates it at construction (resolvePolicy, policyConfigSchema), and calls next() only on "allow".
- S9: mock mode requires ATTEST_ALLOW_MOCK=1 and NODE_ENV in {development,test,sit}. Any other NODE_ENV (including unset) is production and rejects mock, both dev-environment flags, and the new `debug` flag. The guardrail runs in createAttestRouter, attest() and attestMiddleware(). BREAKING: validateProdGuardrails/assertProdGuardrails take an env record instead of a NODE_ENV string.
- S12: every non-2xx response is `{ error, reasons }` (K1). KEY_UNKNOWN gives 401 `attest_key_unknown`. `POST /attest` failures give 403 `attest_denied` (was 401 `{ reason }`); a missing iOS verifier gives 501 `verifier_not_configured` (was `ios_attest_not_configured`); bad bodies give 400 `invalid_request` (was `invalid_body`). The verdict is sent only with `config.debug`. The challenge sends `Cache-Control: no-store`.
- attest() and attestMiddleware() now throw at construction for an invalid policy or an unsafe config (guardrail). Verify-stage store failures are answered 503 in place and no longer reach the app's error middleware.
