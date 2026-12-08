# attest-toolkit 1.0 — Specification and Work Plan

Date: 2026-12-08. Base: branch `feature/v1-critical-fixes` at `08c5fc7`.
Inputs: [SPEC.md](SPEC.md) §7–§9 (normative contracts) and three codebase reviews of 2026-12-08: server, native, tooling.
This document replaces the work sections of [ROADMAP.md](ROADMAP.md). SPEC.md stays the normative contract. Section 2 lists the changes to SPEC.md.

---

## 0. Definition of 1.0

1.0 ships when all of these are true:

1. A real iPhone and a real Android device pass `real` mode end to end against the reference server. The policy result on each device is `allow`, `step-up` and `deny`.
2. Each feature in §8 has a confidence score of 90 or more.
3. No open Critical or Important review finding exists.
4. CI runs on every PR to the default branch. CI runs these jobs: lint, typecheck, unit tests, a native hash-vector job for iOS and Android, a native build for iOS and Android, a pack smoke test, and a Redis integration test.
5. The packages publish as `1.0.0` with provenance. Each package has a README, a LICENSE and correct metadata.
6. The public API (§2) is frozen. An ADR records each decision in §2.

**Current state:** overall score is about 50/100. Only hashing passes (93). The native client cannot produce a real attestation on either platform.

---

## 1. Architecture (1.0 target)

```
 App code
   │  attestFetch(url, init)            ← NEW: the one client entry point
   ▼
 attest-native (JS)  ── per-key FIFO queue: sign + send in sequence
   │  TurboModule (codegen)             ← NEW: replaces legacy bridge module
   ├─ iOS:  DCAppAttestService  (generateKey, attestKey, generateAssertion)
   └─ Android: Play Integrity Standard API (StandardIntegrityTokenProvider)
   ▼
 HTTPS:  X-Attest-* headers, body bytes, path+query exactly as sent
   ▼
 attest-middleware-express
   ├─ createAttestRouter: GET /attest/challenge, POST /attest
   ├─ attest(): body capture → verify → policy → dispatch (allow only on "allow")
   ├─ config: one validated schema (Zod) at construction
   ├─ observability: onVerdict / onError hooks
   ▼
 attest-apple (node-app-attest)  |  attest-google (Google API decoder)
   ▼
 attest-core: hashing, Verdict, ReasonCode, policy, config schema
   ▼
 AttestStore: memory (dev only) | redis (production)
 RateLimiter: memory (dev only) | redis (production)   ← NEW
```

**Ownership rules:**
- `attest-core` has the contracts and no Node-only imports.
- Platform packages verify proofs and produce a `Verdict`. Platform packages do not decide policy.
- The middleware owns transport: body, headers, status codes and dispatch.
- Policy decides `allow`, `step-up` or `deny` from the `Verdict` only.
- The client package owns key lifecycle, signing, request order and recovery.

---

## 2. Contract decisions for 1.0 (freeze these, one ADR each)

| ID | Decision | Specification |
|---|---|---|
| K1 | **One error envelope** | Every non-2xx attest response has the body `{ "error": string, "reasons": ReasonCode[] }`. Status codes: `deny` gives 403 with `attest_denied`. `step-up` gives 428 with `attest_step_up`. If `reasons` contains `KEY_UNKNOWN`, the status is 401 with `attest_key_unknown`. Body over the limit gives 413 with `payload_too_large`. Store or dependency failure gives 503 with `attest_unavailable`. A bad request gives 400 with `invalid_request`. The response contains no `verdict` and no `raw`, unless `debug: true` is set. The production guardrail rejects `debug: true`. |
| K2 | **Fail-closed dispatch** | The middleware calls `next()` only when `policyAction === "allow"`. Any other value gives 403. |
| K3 | **Policy input** | `attest()` accepts a `PolicyBuilder` or a `PolicyConfig`. It calls `.build()` itself. A Zod schema checks the policy at construction. A bad policy throws at startup. |
| K4 | **`trusted` semantics** | `trusted = true` means that the proof is valid and bound to this request. Device level and app level do not change `trusted`. `requirements.device` and `requirements.app` control them. Remove `requirements.trusted`. |
| K5 | **Hard and soft reasons** | Classify every code in a `Record<ReasonCode, "hard" \| "soft" \| "unverified">`. This makes a new unclassified code a compile error. Hard: the 9 current codes. Soft: `APP_UNRECOGNIZED`, `DEVICE_INTEGRITY_LOW`. Unverified: `UNSUPPORTED_DEVICE`. |
| K6 | **Unverified routing** | Header absent or `unverified`: the middleware gives an unverified verdict and does not need the raw body. Unknown platform, or a platform without a configured verifier: unverified verdict. The middleware calls `onError` once per process with `verifier_not_configured`. |
| K7 | **Body contract** | The hash input is the bytes on the wire after transfer decoding and before content decoding. The middleware rejects `Content-Encoding` other than `identity` on protected routes with 415. After `allow`, the middleware sets `req.body` from the raw bytes for `application/json`, and sets `req._body = true`. Invalid JSON gives 400. The package exports `attestRawBodyVerify` for apps that use a global `express.json({ verify })`. |
| K8 | **PATH contract** | PATH is the request target as sent: percent-encoded path plus `?query`. On the client this is `new URL(url).pathname + search`. The server uses `req.originalUrl`. Add a test vector with an encoded path. |
| K9 | **Nonce purpose** | The nonce record stores its purpose: `"attest"` or `"assert"`. `GET /attest/challenge?purpose=attest` asks for a registration nonce. A nonce works only for its purpose. Store interface: `putNonce(nonce, ttlSec, purpose)` and `consumeNonce(nonce, purpose)`. |
| K10 | **Counter rule** | The store accepts `next > stored`. It does not check `expectedMax`. This removes false `COUNTER_REGRESSED` for parallel requests. The single-use nonce still blocks replay. Store interface: `advanceCounter(keyId, next): Promise<boolean>`. |
| K11 | **Key record** | `saveKey(keyId, record)` with `record = { publicKey, counter, environment: "development" \| "production", validationCategory?: number, createdAt }`. `POST /attest` does not overwrite an existing keyId. In that case the response is 409 `key_exists`. |
| K12 | **Config** | One `attestServerConfigSchema` (Zod) is the single source. It contains `mode`, `nonceTtlSec` (an integer from 10 to 600), `apple: { teamId, bundleId \| appIds[], allowDevelopmentEnvironment, allowedValidationCategories }`, `google: { packageName, cloudProjectNumber }`, `bodyLimitBytes`, `debug` and `trustProxy`. Remove `deps.googleConfig` and the top-level `allowDevelopmentEnvironment`. |
| K13 | **Mock mode** | Mock mode needs `mode: "mock"` and `ATTEST_ALLOW_MOCK=1`. `NODE_ENV` must be `development`, `test` or `sit` (allow-list, case-insensitive). The guardrail runs in `createAttestRouter`, `attest()` and `attestMiddleware()`. Client: the mock branch exists only in debug builds (`#if DEBUG`, `FLAG_DEBUGGABLE`, `__DEV__`). |
| K14 | **Module format** | ESM-only. The exports map has the conditions `types`, `import` and `default`, so Node ≥ 24 `require(esm)` works. `engines.node >= 24` in each server package. |
| K15 | **Package names** | **Open — owner decides.** Recommendation: scope all packages as `@attest-toolkit/*` (for example `@attest-toolkit/core`). The unscoped names can collide on npm. |
| K16 | **Client API** | `attestFetch(input, init?)` is the main API. `signRequest` stays for advanced use. Add `resetKey()`. `attest()` is idempotent. |

---

## 3. Work items — server

Each item has an ID, the change, the technical specification, and a "Done when" condition. A source reference such as `C-1` or `I-A` is the finding ID from the review.

### S7 — Async errors must not crash the process (C-1) · Critical
- Wrap each async handler with `wrap(fn) = (req,res,next) => fn(req,res,next).catch(next)`. This applies to `middleware.ts:52`, `:70` and `:174`.
- Add an error handler in the router and in `attest()`. A store error gives 503 `attest_unavailable`. It never calls `next()` to the protected handler.
- Call `onError(err, { stage })` (see O1).
- **Done when:** a test store that throws on each method gives 503 for each of the 3 endpoints, and the process continues.

### S8 — Fail-closed dispatch and policy validation (I-A) · Important
- Implement K2 and K3. Add `policyConfigSchema` in `attest-core`.
- Change the SPEC §7.7 example to show the accepted form.
- **Done when:** these tests give 403 or a startup throw: a builder without `.build()`, `"Deny"`, an unknown action, and a missing `onFail`.

### S9 — Production guardrails (I-B, I-C, M-13) · Important
- Implement K12 and K13. The guardrail fails if any dev flag is true, if mock is on, or if `debug` is on.
- Run the guardrail in all 3 entry points.
- Log a warning at startup in mock mode.
- **Done when:** one test per bypass from the review passes: the apple flag, `NODE_ENV` not set, `NODE_ENV=Production`, and `attest()` without the router.

### S10 — Validate config and verifiers at startup (I-D, M-2, M-11) · Important
- Parse the config with the schema at construction.
- In `real` mode, at least one platform verifier must be configured. Otherwise throw.
- An empty `teamId` or `bundleId` throws.
- Support each entry of `apple.appIds`: try each app ID in turn when the rpIdHash does not match.
- **Done when:** schema tests cover each field, and the bank-server example cannot start in `real` mode without hooks.

### S11 — Body handling (I-K, I-L) · Important
- Implement K6 and K7.
- `rawBodyCapture`: skip capture for unverified requests. Add a body-read timeout of `bodyTimeoutMs` (default 10 000).
- After a 413, drain up to 1 MiB, then close. The client then reads the 413.
- **Done when:** tests pass for:
  - a parser after `attest()`, which gives 200 and a populated `req.body`
  - a global parser with `attestRawBodyVerify`, which gives 200
  - a global parser without the helper and an unverified client under `onUnverified("allow")`, which gives 200
  - gzip, which gives 415
  - a 200 KB chunked body, where the client receives 413

### S12 — Response hygiene and error envelope (K1, I-M, M-1, M-4) · Important
- Implement K1 for all paths, including `POST /attest`.
- `GET /attest/challenge` sets `Cache-Control: no-store`.
- Remove the verdict echo from the bank-server example.
- **Done when:** a contract test checks the status code and body for each reason path.

### S13 — Nonce purpose and counter rule (K9, K10, H-4, M-3)
- Implement K9 and K10 in both stores and in the verify path.
- **Done when:** a registration nonce used on an assertion gives `NONCE_UNKNOWN`, and two parallel requests with counters 5 and 6 both pass, in any order.

### A5 — Apple environment and validation category (I-E) · Important
- Store `environment` and `validationCategory` in the key record (K11).
- Pass `authenticatorExtensions` to node-app-attest.
- Enforce `allowedValidationCategories`: production `[4]` (App Store), UAT `[2, 4]`.
- Turn on the `ENVIRONMENT_MISMATCH` check at assertion time.
- **Done when:** tests with a fake device and a recorded fixture reject a dev key in production and a TestFlight key in production.

### A6 — Android `trusted` semantics (I-G, M-7) · Important
- Implement K4 in `attest-google`.
- Map these fields:
  - `appRecognitionVerdict`: `PLAY_RECOGNIZED` gives `genuine`. `UNRECOGNIZED_VERSION` gives `unrecognized` with `APP_UNRECOGNIZED`. Any other value gives `unknown`.
  - `deviceRecognitionVerdict`: `strong`, `standard` or `basic` gives the device level.
  - `appAccessRiskVerdict`: maps to `risk`.
- **Done when:** a `basic` device passes `require({ device: ["basic", ...] })`, and an unrecognized APK gets `APP_UNRECOGNIZED`.

### A7 — Android token freshness · Important
- Reject a token when `requestDetails.timestampMillis` is older than `maxTokenAgeSec` (default 60) or in the future by more than 10 s. The reason is `TOKEN_EXPIRED`.
- **Done when:** tests with an injected clock cover the boundaries.

### A8 — Ship the Google decoder (I-H) · Important
- Add `createGoogleApiDecodeHooks({ credentials, packageName })`. It calls `playintegrity.v1.decodeIntegrityToken` through `@googleapis/playintegrity`, as an optional peer dependency.
- Use a timeout of 5 s. A decode failure gives `SIGNATURE_INVALID`. A network or quota failure throws, which gives 503 through S7.
- Document that a custom decoder must not decode the JWS payload without verification.
- **Done when:** unit tests with a mocked Google client pass, and one manual run with a real device token passes (recorded in E5).

### M3 — Stores and rate limiting (I-I, I-J, M-5) · Important
- **Memory store:**
  - Evict expired nonces with a sweep every 60 s.
  - Cap the number of nonces at `maxNonces` (default 100 000). Above the cap, `putNonce` throws, which gives 503.
  - Document that the memory store is for one process and development only.
- **Redis store:**
  - Use `defineCommand` for the scripts. This recovers from `NOSCRIPT`.
  - Check each `exec()` result.
  - In Lua, treat TTL `-1` as expired.
  - Return `"expired"` correctly: keep a tombstone for 2 × TTL.
  - Validate that `ttlSec` is a positive integer.
  - Give key records an optional TTL (`keyTtlSec`).
  - Document that Cluster needs the hash tag `{attest}`.
- **Rate limiter:**
  - Use the `RateLimiter` interface `{ hit(key, limit, windowSec): Promise<boolean> }`.
  - Add a memory limiter with eviction, and a Redis limiter.
  - Key by `req.ip` with the Express `trust proxy` setting.
  - Limit `/attest/challenge` per IP and `POST /attest` per IP and per keyId.
- **Done when:** a CI job runs the store contract test suite against Redis 7 (a service container) and against the memory store. The rate limiter has tests.

### O1 — Observability (I-F) · Important
- Add `onVerdict(event)` and `onError(err, ctx)` to the middleware options.
- `event` = `{ route, platform, action, reasons, keyId?, latencyMs }`.
- Give internal failures a `cause` string. The `cause` goes to `onError` only, never to the client.
- Replace each empty `catch {}` with a call to `onError`.
- **Done when:** tests show 1 event per request and 1 error per internal failure.

---

## 4. Work items — native client

### B1 — iOS registration (C1, I6) · Critical
- `attest()` does these steps:
  1. If a keyId is stored, it returns.
  2. `GET /attest/challenge?purpose=attest`.
  3. `generateKey`.
  4. `attestKey(keyId, clientDataHash: SHA256(UTF8(nonce)))`.
  5. `POST /attest {keyId, attestation(base64), nonce}`.
  6. It stores the keyId only after a 204.
- On a failure it deletes the key and rejects with a stable code (B6).
- **Done when:** a real device registers once, a second call makes no network request, and the server stores the key with `environment`.

### B2 — iOS key storage and signing (I1, I2, M1) · Important
- Keychain: `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`. Check each `OSStatus`. A Keychain error rejects with `E_KEYCHAIN`. A Keychain error never falls back to `unverified`.
- Detect a reinstall. A `UserDefaults` install marker that is missing clears the stale keyId.
- Map `DCError.invalidKey` to `E_KEY_INVALID`. This triggers recovery (B5).
- Put all module state in one serial queue or a Swift actor.
- **Done when:** XCTest unit tests for the storage wrapper pass, and a manual test after a reinstall re-registers.

### B3 — Android Play Integrity Standard API (C2) · Critical
- `configure` parses `cloudProjectNumber` as a `Long`. In real mode, a missing value rejects.
- `attest()`:
  - Calls `IntegrityManagerFactory.createStandard(ctx).prepareIntegrityToken(...)`.
  - Caches the `StandardIntegrityTokenProvider`.
  - Is idempotent.
- `signRequest`:
  - Calls `provider.request(setRequestHash(base64NoWrap(clientHash)))`.
  - On `INTEGRITY_TOKEN_PROVIDER_INVALID`, prepares again once and tries once more.
- `isSupported` uses `GoogleApiAvailability.isGooglePlayServicesAvailable`.
- Remove the placeholder token and the sign mutex. Play Integrity has no counter.
- **Done when:** a real device gets a token that A8 decodes with a matching `requestHash`.

### B4 — Challenge fetch robustness (I4, M3) · Important
- Both platforms:
  - Connect and read timeouts of 10 s.
  - Accept only a 2xx response.
  - Parse JSON with `JSONSerialization` or `JSONObject`.
  - One retry on a network error before any nonce is issued.
  - Always disconnect.
- Android: fetch outside any lock.
- Error codes: `E_NONCE_HTTP_<status>` and `E_NONCE_TIMEOUT`. The error message contains no URL.
- **Done when:** unit tests with a local HTTP stub pass on both platforms.

### B5 — `attestFetch`, request order and KEY_UNKNOWN recovery (C3, I1, M10) · Critical
- Add `attestFetch(input, init)` in `attest-native/src`. It does these steps:
  1. It derives the method, the PATH (K8) and the body bytes. The body can be a string, an `ArrayBuffer` or a `Uint8Array`. It sends exactly those bytes.
  2. It queues sign and send for the key in FIFO order.
  3. It calls `signRequest`, merges the headers, and calls `fetch`.
  4. A 401 with `attest_key_unknown`, or a local `E_KEY_INVALID`, triggers recovery. Recovery is `resetKey()`, then `attest()`, then one new sign and send. Recovery runs at most once per call.
- Delete `src/http.ts`.
- **Done when:** JS tests with a fake native module cover order, recovery once, no second recovery, and body bytes equal to the signed bytes.

### B6 — Stable error codes and config validation (M2, M3)
- Codes: `E_NOT_CONFIGURED`, `E_UNSUPPORTED`, `E_NONCE_HTTP_<n>`, `E_NONCE_TIMEOUT`, `E_ATTEST_REJECTED`, `E_KEY_INVALID`, `E_KEYCHAIN`, `E_INTEGRITY_<code>`.
- `configure` validates `mode ∈ {real, mock}` and an http(s) `baseUrl`.
- **Done when:** the codes are documented in the package README, and each code has a test.

### B7 — Mock mode only in debug builds (I3) · Important
- Implement the client part of K13. In a release build, `mode: "mock"` rejects with `E_UNSUPPORTED`.
- **Done when:** a release build test on each platform rejects mock.

### B8 — TurboModule with codegen (I7, M5, M9)
- Add `codegenConfig: { name: "RNAttestSpec", type: "modules", jsSrcsDir: "src" }`.
- Use `TurboModuleRegistry.getEnforcing` with lazy resolve, so that import does not throw.
- iOS: an ObjC++ shim forwards to Swift.
- Android: extend `NativeAttestSpec`.
- Set `peerDependencies.react-native` to `>=0.76`.
- **Done when:** bank-host builds with the new architecture on both platforms, and the Spec types match the native signatures.

### B9 — Native hash vectors in CI (I5) · Important
- Android: add `testImplementation junit:junit:4.13.2` and `org.json:json:20240303`. `./gradlew :attest-native:test` runs the vectors.
- iOS: add a SwiftPM test target, or a `swiftc` harness that runs `AttestHashing.swift` against `test-vectors/hashing.json`.
- **Done when:** both CI jobs (T2) pass all vectors.

---

## 5. Work items — tooling, packaging and release

### T1 — Default branch · Important · **Owner action**
- On GitHub, make `main` the default branch and delete the stale `master`. Make the CI check required on `main`.
- Do this first. Without it, no CI check runs on PRs.

### T2 — CI jobs (I6 tooling, I5 native) · Important
These jobs run on `pull_request` and `push` to `main`:

| Job | Runner | Steps |
|---|---|---|
| `node` | ubuntu | install `--frozen-lockfile`, lint, build, typecheck, test with coverage (≥ 90/90/85/90 for each server package) |
| `redis` | ubuntu + `redis:7` service | store and rate-limiter contract tests |
| `android` | ubuntu, JDK 17 | `./gradlew :attest-native:test` and an `assembleDebug` of bank-host |
| `ios` | macOS | hash vectors, then `pod install` and `xcodebuild` of bank-host for the simulator |
| `pack` | ubuntu | `pnpm -r pack`, install each tarball in a temp project, `import` and `require` smoke test |
| `changeset` | ubuntu | `changeset status --since=origin/main` |

Pin the versions: Node `24.x` through `.nvmrc`, and pnpm through `packageManager`.

### T3 — Lint and format
- Add ESLint (typescript-eslint, flat config) and Prettier at the root. Each package has a `lint` script. Lint has no warnings.

### T4 — Packaging (I3–I5, I7, I8 tooling; I8 native) · Important
- Implement K14 and K15.
- Each package gets these fields: `description`, `license: "MIT"` (or the owner's choice), `repository`, `homepage`, `keywords`, `engines`, `sideEffects: false`, `files: ["dist", "README.md", "LICENSE"]` and `publishConfig: { access: "public", provenance: true }`.
- `attest-middleware-express`:
  - `express` is a peer dependency only (`^4.21 || ^5`).
  - `@types/express` matches the runtime.
  - `attest-apple` and `attest-google` are optional peers (`peerDependenciesMeta`), loaded with dynamic import.
- `attest-google`: `@googleapis/playintegrity` is an optional peer, used by A8.
- `attest-native`:
  - Exclude tests from bob and `files`. Remove `cpp` from `files`.
  - The podspec gets the real `homepage`, `author` and `source`.
  - Gradle uses `rootProject.ext` SDK versions with defaults, has no buildscript classpath, and adds `consumer-rules.pro`.
- **Done when:** the T2 `pack` job passes, and `npm pack --dry-run` lists no test files.

### T5 — Remove postinstall patches (I9 tooling)
- Move the patches to `pnpm patch` (`patchedDependencies`), or to an opt-in `demo:setup` script. Plain `pnpm install` modifies no file in `node_modules`.

### T6 — Release process (I1 tooling)
- Merge the changesets into one `major` changeset for each package.
- Use pre mode `rc` for `1.0.0-rc.N`, then exit pre mode for `1.0.0`.
- Add a `release.yml` with `changesets/action` and npm provenance (OIDC). Use the `baseBranch: "main"` setting.
- **Done when:** an rc publishes from CI to npm and installs in a clean project.

### T7 — Scripts cleanup (M16)
- Replace the 4 `scripts/run-*.mjs` wrappers with direct bins (`tsup`, `vitest`, `tsx`, `bob`). Remove the `public-hoist-pattern` entries that only these wrappers need. Keep `node-linker=hoisted` only if React Native needs it.

---

## 6. Work items — documentation and examples

### D1 — SPEC.md update
- Put the decisions K1–K16 into §7. Change §7.1 (add `attestFetch` and `resetKey`), §7.2 (PATH as encoded), §7.3 (unknown platform), §7.4 (status table and `purpose`), §7.5 (`trusted`) and §7.6 (store interface).
- Fix §6. CI must match T2.

### D2 — ADRs
- Write Context, Decision and Consequences for ADR 0003–0012.
- Add new ADRs: hard-reason precedence (K5), error envelope (K1), body contract (K7), unverified routing (K6), nonce purpose and counter rule (K9, K10), ESM-only (K14), and `attestFetch` as the client entry point (K16).

### D3 — READMEs
- **Root README:** what the toolkit does, install, a 20-line server quickstart and a 10-line client quickstart.
- **One README per package:** API, options and errors.
- **attest-native README:** iOS App Attest capability and entitlement setup, the Play Integrity cloud project, the PATH and body contract, and the error codes.
- **Integration guide** (`docs/integration.md`): middleware order, proxies (`trust proxy`), body parsers, compression, multi-instance deployment with Redis, and a production checklist.

### D4 — ROADMAP.md
- Replace the work sections with a link to this document. Keep the findings history.

### E1 — Examples
- **bank-server:**
  - Default `mode` is `real`. Mock requires `ATTEST_ALLOW_MOCK=1`.
  - Uses the Redis store when `REDIS_URL` is set.
  - Wires the Apple hooks and the A8 Google decoder.
  - No verdict in responses.
- **bank-host:**
  - Uses `attestFetch`.
  - Has a mock/real switch through `.env`.
  - The iOS `.entitlements` has `appattest-environment` (development for Debug, production for Release) and a configurable bundle ID.
  - Has an Android cloud project number from config.
  - Has error handling for each error code.
  - The Jest mock returns SPEC headers.
- Delete `examples/bank-app`.
- **Done when:** milestone 5 of SPEC (allow, step-up and deny on real devices) passes with bank-host and bank-server.

### E5 — Recorded device fixtures
- Record 1 real iOS attestation and 2 real assertions (development environment). Record 1 real Android token with its decoded verdict. Save them under `test-vectors/devices/`.
- Server tests verify the recorded fixtures with a fixed clock.

---

## 7. Order of work

| Phase | Items | Exit condition |
|---|---|---|
| 0. Merge | Merge `feature/v1-critical-fixes`. T1. | CI runs on PRs to `main` |
| 1. Server safety | S7, S8, S9, S12 | No fail-open and no crash paths. Contract tests pass. |
| 2. Contracts | K1–K16 decided, D1, S10, S11, S13, A6, O1 | SPEC §7 frozen. ADRs merged. |
| 3. Real devices | B1, B2, B3, B4, B5, B6, B7, A5, A7, A8, E5 | Real iOS and Android pass end to end in the dev environment |
| 4. Production hardening | M3, B8, B9, T2, T3 | All CI jobs pass. The Redis job passes. |
| 5. Release | T4, T5, T6, T7, D2, D3, D4, E1 | `1.0.0-rc.1` published. Milestone 5 demo recorded. |
| 6. GA | Fix rc findings | All §8 rows ≥ 90. Publish `1.0.0`. |

Phases 1 and 3 can run at the same time: server work and native work do not share files. Phase 3 needs the K1, K9 and K11 decisions from phase 2 first.

---

## 8. Acceptance table (each row must reach 90 or more)

| Feature | Now | Items that move it to 90 or more |
|---|---:|---|
| Hashing (TS, Swift, Kotlin) | 93 / 60 | K8, B9 |
| Challenge / nonce | 65 | S7, S12, S13, M3 |
| Memory store | 75 | M3 |
| Redis store | 45 | M3, T2 `redis` |
| iOS registration (server) | 55 | A5, K11, E5 |
| iOS assertion (server) | 68 | A5, S10, E5 |
| Android verify (server) | 40 | A6, A7, A8, E5 |
| Policy | 65 | S8, K4, K5 |
| Middleware | 50 | S7, S8, S11, S12 |
| Mock mode and guardrails | 55–60 | S9, B7 |
| Unverified clients | 65 | K6, S11 |
| Rate limiting | 25 | M3 |
| KEY_UNKNOWN recovery | 3–45 | K1, B5 |
| Observability | 0 | O1 |
| iOS client | 10 | B1, B2, B4, B6 |
| iOS signing | 45 | B2, B5 |
| Android client | 5 | B3, B4, B6 |
| JS bindings | 60 | B5, B8 |
| Packaging | 35–55 | T4, T6 |
| CI | 62 | T1, T2, T3 |
| Docs | 55 | D1–D4 |
| Examples | 15–55 | E1 |

---

## 9. Not in 1.0

- Frameworks other than Express (Fastify, Hono). The `attest-core` and platform packages stay framework-free, so these can come later.
- Expo config plugin. Bare React Native only (ADR-0011).
- A server-side SDK in a language other than TypeScript.
- Risk scoring beyond the Play Integrity `appAccessRiskVerdict` and the counter.
- Web or desktop clients.

## 10. Open decisions (owner)

1. **K15 package names:** use the scope `@attest-toolkit/*` or keep the unscoped names. Check npm for availability.
2. **License:** MIT is the recommendation.
3. **Express 5 support** in 1.0, or Express 4 only.
4. **Production iOS policy:** accept validation category 4 only (App Store), or also accept 2 (TestFlight) in production.
