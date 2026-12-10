---
"@attest-toolkit/core": major
"@attest-toolkit/middleware-express": major
"@attest-toolkit/apple": major
"@attest-toolkit/google": major
"@attest-toolkit/store-memory": major
"@attest-toolkit/store-redis": major
---

1.0 phase 2 — contracts.
- S10/K12: one validated config schema (`attestServerConfigSchema`, `resolveServerConfig`), parsed at construction. Removed: top-level `allowDevelopmentEnvironment`, `deps.googleConfig`/`googleDecode` (use `config.google` + `googleHooks`), the `APPLE_TEAM_ID`/`APPLE_BUNDLE_ID` env fallbacks. `apple` accepts `teamId` + `bundleId` and/or `appIds`; each app ID is tried on an appId mismatch (`AppleVerifierConfig` is now `{ appIds, allowDevelopmentEnvironment }`). Real mode requires a configured verifier. New `bodyLimitBytes`, `trustProxy` and `allowedValidationCategories` fields.
- S13/K9–K11: AttestStore is putNonce(n, ttl, purpose), consumeNonce(n, purpose), saveKey(keyId, record) → boolean (no overwrite; 409 key_exists), getKey → AttestKeyRecord, advanceCounter(keyId, next) (max; replaces compareAndSetCounter). GET /attest/challenge?purpose=attest|assert.
- A6/K4/K5: trusted = proof valid and bound; device/app level never change it. REASON_CLASS classifies every reason code. requirements.trusted removed. Android: basic devices are trusted (policy decides), UNRECOGNIZED_VERSION is soft, appAccessRiskVerdict maps to risk.
- O1: onVerdict({ route, platform, action, reasons, keyId, latencyMs }) once per decided request; onError ctx gains cause (dependency_failed | verifier_not_configured | proof_rejected | body_stream_error). Callback failures never change the response.
- S11/K6/K7: unverified requests skip body capture; non-identity Content-Encoding → 415; slow body → 408 (bodyTimeoutMs, default 10s); oversize bodies are drained (≤1 MiB) so the client reads 413; after allow, JSON bodies populate req.body; new attestRawBodyVerify for global express.json({ verify }). Unknown or unconfigured platforms route to onUnverified and report verifier_not_configured once.
- D1: SPEC.md §7 records K1–K16 (K15 package names open for the owner); new hashing vector for an encoded PATH (K8).
