---
"@attest-toolkit/core": patch
"@attest-toolkit/apple": patch
"@attest-toolkit/google": patch
"@attest-toolkit/middleware-express": patch
"@attest-toolkit/store-memory": patch
"@attest-toolkit/store-redis": patch
---

Freeze the public export surface (SPEC 7.12). Each package now has an API snapshot test, and every server package exports `./package.json`. The following were internal and are no longer exported (not part of the frozen API):

- middleware-express: `wrapAsync`, `applyPolicy`, `verifyAttestedRequest`, `rejectionFor`, `sendAttestError`, `createAttestErrorHandler`, types `AttestErrorBody`, `AttestErrorCode`.
- store-redis: `ADVANCE_COUNTER_SCRIPT`, `CONSUME_NONCE_SCRIPT`, `SAVE_KEY_SCRIPT`, `RATE_HIT_SCRIPT`.
- core: `computeClientHashHex`, `policyActionSchema`, `policyConfigSchema`, `challengeResponseSchema`, `validateProdGuardrails`, `PolicyBuilder` (now type-only; use `require()`), types `AttestPlatform`, `AttestServerMode`, `ProdGuardrailResult`.
