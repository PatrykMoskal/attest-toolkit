# @attest-toolkit/middleware-express

## 1.0.0-rc.1

### Patch Changes

- abd32ee: Two behaviour changes to the verdict contract.

  - iOS: a key whose app ID matched your configuration now returns `app: "genuine"` in every environment. Before, development and TestFlight keys returned `app: "unknown"`, so `require({ app: "genuine" })` rejected them even with `allowDevelopmentEnvironment: true`.
  - Policy: `evaluatePolicy` now returns `"deny"` for every `trusted: false` verdict that is not `device: "unverified"`, whatever `onFail` says. Before, `onFail("allow")` or `onFail("step-up")` could admit an untrusted verdict. `onFail` now applies only to a trusted verdict that misses a `requirements.app` or `requirements.device` rule. `onUnverified` still decides unverified devices.

- 5f344be: Freeze the public export surface (SPEC 7.12). Each package now has an API snapshot test, and every server package exports `./package.json`. The following were internal and are no longer exported (not part of the frozen API):

  - middleware-express: `wrapAsync`, `applyPolicy`, `verifyAttestedRequest`, `rejectionFor`, `sendAttestError`, `createAttestErrorHandler`, types `AttestErrorBody`, `AttestErrorCode`.
  - store-redis: `ADVANCE_COUNTER_SCRIPT`, `CONSUME_NONCE_SCRIPT`, `SAVE_KEY_SCRIPT`, `RATE_HIT_SCRIPT`.
  - core: `computeClientHashHex`, `policyActionSchema`, `policyConfigSchema`, `challengeResponseSchema`, `validateProdGuardrails`, `PolicyBuilder` (now type-only; use `require()`), types `AttestPlatform`, `AttestServerMode`, `ProdGuardrailResult`.

- a964ce0: Android hardening.

  - Android tokens with characters outside `A-Za-z0-9_.-` or longer than 16384 characters now give `SIGNATURE_INVALID` without calling Google's decode API.
  - New optional `rateLimits.verifyPerIpPerMinute` limits verifier calls on protected routes per client IP (429 `rate_limited`). It has no default. Size it for CGNAT.
  - `createGoogleApiDecodeHooks` exposes `packageName`. Setup throws when it differs from `config.google.packageName`. `google.cloudProjectNumber` is informational only.
  - `onError` is called once with cause `trust_proxy_unset` when `X-Forwarded-For` is present but `trustProxy` is `false`.

- 8be64e8: - Memory store: the constructor throws a `TypeError` when `maxNonces` is not a positive integer or `sweepIntervalMs` is not an integer from 1 to 2147483647. Before, `NaN` removed the nonce cap silently.
  - Redis store: `getKey` returns `null` for a key record whose `environment` is missing or unknown, or whose `counter` is not a non-negative integer, so the device re-attests. Before, such a record counted as a production key, or switched off the counter check.
  - Redis store: string replies (ioredis `stringNumbers: true`) are accepted.
  - Middleware: a missing verifier is reported to `onError` once per `deps` object. Before, only the first router in a process was told.
  - Middleware: `POST /attest` answers every JSON parser error with `{ error, reasons }`. Before, an unsupported encoding or charset gave an HTML page.
  - Apple verifier: an attestation whose `environment` is neither `production` nor an allowed `development` gives `ENVIRONMENT_MISMATCH`. Only custom hooks can return such a value.
  - Native: `configure` with a `baseUrl` that is not a string rejects `E_NOT_CONFIGURED`. `resetKey()` waits for a running `attest()`.
- Updated dependencies [abd32ee]
- Updated dependencies [5f344be]
- Updated dependencies [badea3d]
- Updated dependencies [a964ce0]
- Updated dependencies [9d9fdc0]
  - @attest-toolkit/core@1.0.0-rc.1

## 1.0.0-rc.0

### Major Changes

- f381f7d: Initial public release of the React Native Attestation Toolkit.

  ## v1.0 critical fixes

  v1.0 critical fixes. Breaking changes:

  - `AppleVerifyHooks.verifyAssertion` no longer receives `signCount`. Custom hooks must call node-app-attest with `signCount` 0 and let the toolkit own counter checks.
  - Hard reason codes (see SPEC section 7.7) always deny, regardless of `onFail` or `onUnverified`. `requirements.trusted` is deprecated and has no effect.
  - Protected routes reject bodies over `bodyLimitBytes` (default 102400) with `413`.
  - Unknown or unconfigured platforms are now treated as unverified (`onUnverified`), not `onFail`.
  - Android requires the package name to match in both `appIntegrity` and `requestDetails`.

  ## Phase 1: server safety

  1.0 phase 1 — server safety.
  - S7: a store or dependency failure in any attest route gives 503 `attest_unavailable`. It never crashes the process and never reaches the protected handler. The new `onError(err, { stage })` option reports it.
  - S8: attest() accepts a PolicyBuilder or a PolicyConfig, validates it at construction (resolvePolicy, policyConfigSchema), and calls next() only on "allow".
  - S9: mock mode requires ATTEST_ALLOW_MOCK=1 and NODE_ENV in {development,test,sit}. Any other NODE_ENV (including unset) is production and rejects mock, both dev-environment flags, and the new `debug` flag. The guardrail runs in createAttestRouter, attest() and attestMiddleware(). BREAKING: validateProdGuardrails/assertProdGuardrails take an env record instead of a NODE_ENV string.
  - S12: every non-2xx response is `{ error, reasons }` (K1). KEY_UNKNOWN gives 401 `attest_key_unknown`. `POST /attest` failures give 403 `attest_denied` (was 401 `{ reason }`); a missing iOS verifier gives 501 `verifier_not_configured` (was `ios_attest_not_configured`); bad bodies give 400 `invalid_request` (was `invalid_body`). The verdict is sent only with `config.debug`. The challenge sends `Cache-Control: no-store`.
  - attest() and attestMiddleware() now throw at construction for an invalid policy or an unsafe config (guardrail). Verify-stage store failures are answered 503 in place and no longer reach the app's error middleware.

  ## Phase 2: contracts

  1.0 phase 2 — contracts.
  - S10/K12: one validated config schema (`attestServerConfigSchema`, `resolveServerConfig`), parsed at construction. Removed: top-level `allowDevelopmentEnvironment`, `deps.googleConfig`/`googleDecode` (use `config.google` + `googleHooks`), the `APPLE_TEAM_ID`/`APPLE_BUNDLE_ID` env fallbacks. `apple` accepts `teamId` + `bundleId` and/or `appIds`; each app ID is tried on an appId mismatch (`AppleVerifierConfig` is now `{ appIds, allowDevelopmentEnvironment }`). Real mode requires a configured verifier. New `bodyLimitBytes`, `trustProxy` and `allowedValidationCategories` fields.
  - S13/K9–K11: AttestStore is putNonce(n, ttl, purpose), consumeNonce(n, purpose), saveKey(keyId, record) → boolean (no overwrite; 409 key_exists), getKey → AttestKeyRecord, advanceCounter(keyId, next) (max; replaces compareAndSetCounter). GET /attest/challenge?purpose=attest|assert.
  - A6/K4/K5: trusted = proof valid and bound; device/app level never change it. REASON_CLASS classifies every reason code. requirements.trusted removed. Android: basic devices are trusted (policy decides), UNRECOGNIZED_VERSION is soft, appAccessRiskVerdict maps to risk.
  - O1: onVerdict({ route, platform, action, reasons, keyId, latencyMs }) once per decided request; onError ctx gains cause (dependency_failed | verifier_not_configured | proof_rejected | body_stream_error). Callback failures never change the response.
  - S11/K6/K7: unverified requests skip body capture; non-identity Content-Encoding → 415; slow body → 408 (bodyTimeoutMs, default 10s); oversize bodies are drained (≤1 MiB) so the client reads 413; after allow, JSON bodies populate req.body; new attestRawBodyVerify for global express.json({ verify }). Unknown or unconfigured platforms route to onUnverified and report verifier_not_configured once.
  - D1: SPEC.md §7 records K1–K16 (K15 package names open for the owner); new hashing vector for an encoded PATH (K8).

  ## Volume 2: server and client completion

  1.0 volume 2 (server and client completion).

  Breaking changes:

  - POST /attest: `keyId` must be 1-64 base64/base64url characters, otherwise 400 `invalid_request`.
  - Phase 2 leftovers: no onVerdict for an invalid-JSON 400; client aborts are not reported to onError; bodyTimeoutMs must be > 0; JSON bodies must be an object or array; apple.teamId may not contain a dot.
  - M3 memory store: expired nonces report "expired"; ttlSec validated; maxNonces cap (100 000) and a 60 s sweep; close().
  - M3 Redis store: options object ({ prefix, keyTtlSec }); keys use the {attest} hash tag (Cluster-safe), so existing key records under the old layout (`attest:key:<id>`) are not read: re-register devices, or stop/drain old-version workers, copy `<prefix>key:*` to `<prefix>{attest}:key:*` with TTLs (DUMP/PTTL/RESTORE ... REPLACE, TTL 0 for no expiry), then start the new version (nonces are not copied; see SPEC for the rollback procedure: never run the old version on the old records after the new one has accepted an assertion or a registration, and delete old-layout keys only after committing to the new version); requires Redis 4.0.0 or later; scripts via defineCommand; exec() errors surface; expired nonces report "expired".
  - M3 rate limiting: RateLimiter is { hit(key, limit, windowSec) }; InMemoryRateLimiter with eviction; RedisRateLimiter; client IP from config.trustProxy (default false: behind a proxy or load balancer you must set config.trustProxy, otherwise all clients share one limit); POST /attest limited per IP and keyId (the keyId budget is charged before proof of ownership; accepted, see SPEC); config.rateLimits; IPv6 keyed per /64 (IPv4-mapped and NAT64 `64:ff9b::/96` addresses keyed as the embedded IPv4).
  - Config: apple.allowedValidationCategories must be a non-empty list of uint32; production refuses category 3; Google timeoutMs must be a positive integer.
  - A5: registration stores validationCategory and enforces apple.allowedValidationCategories (default [4]); development keys are rejected at assertion time unless allowed.
  - A7: Android tokens older than google.maxTokenAgeSec (default 60) or >10 s in the future give TOKEN_EXPIRED.
  - A8: createGoogleApiDecodeHooks (optional peer @googleapis/playintegrity >=18 <29, install it yourself; 5 s timeout; the decode request is aborted at the deadline). New AttestDependencyError: verifier hooks throw it for network/quota failures, which give 503 instead of SIGNATURE_INVALID.
  - R8: AttestDependencyError.is() recognises the error across duplicate @attest-toolkit/core copies; a decodeToken hook resolving to a non-object gives SIGNATURE_INVALID.
  - @attest-toolkit/google: createGoogleApiDecodeHooks accepts service-account JSON only (client_email and private_key; checked at creation); external_account and authorized_user credentials throw TypeError. `credentials` is service-account keys; for ADC or Workload Identity Federation pass a ready `client` (exactly one of `credentials` / `client` is required, else TypeError). universe_domain and quota_project_id from the key are honoured.
  - Exports MemoryAttestStoreOptions and RedisAttestStoreOptions; the test-only importer option is no longer public.

  ## Volume 2: client
  - B5/B6/B8 (JS): attestFetch (FIFO, exact bytes, K8 PATH, one KEY_UNKNOWN recovery), resetKey, AttestError codes, configure validation, lazy TurboModule (codegen RNAttestSpec), react-native >= 0.76.
  - Review fixes (I1-I3): URL encode sets match the native stacks (`|^[]` in path; `{}|^`'[]`in query; lone`%`becomes`%25`); `attestFetch`omits`body` when empty and defaults Content-Type (`text/plain;charset=UTF-8`for strings,`application/octet-stream`for bytes) when the caller gives none;`getAttestModule` is no longer exported from the package index (SPEC §7 surface).
  - B1/B2/B7 (iOS): real App Attest registration and assertions, Keychain storage with reinstall detection, stable error codes, mock only in debug builds.
  - B3/B4/B7 (Android): Play Integrity Standard API with provider caching and one re-prepare, robust challenge fetch, stable error codes, mock only in debuggable builds.
  - Documented client behaviour (SPEC §7.1): every method except `configure` rejects `E_NOT_CONFIGURED` before `configure()`; Android Play calls time out after 30 s (`E_ATTEST_REJECTED`) and `E_INTEGRITY_<n>` carries the numeric Play error code (for example `E_INTEGRITY_-19`); iOS `E_KEY_INVALID`/`E_KEYCHAIN`/`E_NONCE_TIMEOUT` rules; a non-HTTP challenge response is `E_NONCE_HTTP_0` on both platforms.

  ## Packaging
  - T4/K14: exports gain the default condition (require works on Node 24); engines, license, repository and provenance metadata; express is a peer dependency; optional peers for the platform packages.

  ## Express 5
  - O3: supports Express 5 alongside Express 4.21 (peer range `^4.21 || ^5`); the suite also runs on Express 5.

  ## Documentation
  - Add package READMEs.

### Patch Changes

- Updated dependencies [f381f7d]
  - @attest-toolkit/core@1.0.0-rc.0
  - @attest-toolkit/apple@1.0.0-rc.0
  - @attest-toolkit/google@1.0.0-rc.0
