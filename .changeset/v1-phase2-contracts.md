---
"attest-core": major
"attest-middleware-express": major
"attest-apple": major
"attest-google": major
"attest-store-memory": major
"attest-store-redis": major
---

1.0 phase 2 — contracts.
- S10/K12: one validated config schema (`attestServerConfigSchema`, `resolveServerConfig`), parsed at construction. Removed: top-level `allowDevelopmentEnvironment`, `deps.googleConfig`/`googleDecode` (use `config.google` + `googleHooks`), the `APPLE_TEAM_ID`/`APPLE_BUNDLE_ID` env fallbacks. `apple` accepts `teamId` + `bundleId` and/or `appIds`; each app ID is tried on an appId mismatch (`AppleVerifierConfig` is now `{ appIds, allowDevelopmentEnvironment }`). Real mode requires a configured verifier. New `bodyLimitBytes`, `trustProxy` and `allowedValidationCategories` fields.
