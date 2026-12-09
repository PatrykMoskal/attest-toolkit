# attest-toolkit 1.0 — Volume 2 Implementation Plan (phases 3–6)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close every gap between `main` (1d5afec, phases 1–2 merged) and the 1.0 definition in `spec_1.0.md` §0, and publish `1.0.0`.

**Architecture:** The work has three parts, and you can execute each part as a separate plan:
- **Part A** finishes the server packages: Apple and Android verification, stores, rate limiting and phase 2 leftovers.
- **Part B** makes the React Native client produce real attestations. It moves the logic that can be tested into plain Swift and Kotlin units with their own tests, and puts a small JS layer (`attestFetch`) on top.
- **Part C** adds lint, packaging, CI, docs, examples and the release.

Parts A and B do not share files. Part C needs the A and B names in its READMEs and CI jobs.

**Tech Stack:**
- Server: TypeScript (strict, ESM), Node 24, Express 4, Zod 3, Vitest 2, ioredis 5, Redis 7, node-app-attest 2.2, `@googleapis/playintegrity`.
- Client: React Native ≥ 0.76 (new architecture) with Swift (iOS 14+, SwiftPM tests) and Kotlin (JDK 17, JUnit 4).
- Tooling: pnpm 9.15, Turborepo, Changesets, GitHub Actions.

**Spec:** `spec_1.0.md` (§0 definition, §2 decisions K1–K16, §3–§6 work items, §8 acceptance table). `SPEC.md` §7 is the frozen contract. Read both.

**Starting point:** `main` at 1d5afec.
- Done in phases 1–2: S7, S8, S9, S10, S11, S12, S13, A6, O1, D1.
- The readiness review of 2026-12-08 found the gaps that this plan closes. Each task names the work item it implements.

## Owner actions and open decisions (do these before the gated tasks)

| # | Item | Gates |
|---|---|---|
| O1 | **K15 package names**: `@attest-toolkit/*` or unscoped. All 7 unscoped names were free on npm on 2026-12-08. | C2, C6, C7 |
| O2 | **License**: MIT recommended. The root `LICENSE` exists; confirm its type. | C2 |
| O3 | **Express 5 support**: peer range `^4.21 \|\| ^5`, or `^4.21` only. | A3, C2 |
| O4 | **Production iOS validation categories**: `[4]` (App Store) only, or `[2, 4]` (also TestFlight). | A4 |
| O5 | **Phase 2 ruling M4**: an Android package mismatch gives `trusted: false` with only the soft `APP_UNRECOGNIZED`, so `onFail("allow")` admits it. Keep (R6), or deny every untrusted verdict that is not unverified. | A0 |
| O6 | **T1**: delete the stale `master` branch (43 commits behind, 1 commit ahead: check that commit first). Make the CI checks required on `main`. | C4 |
| O7 | **Accounts**: Apple Developer team with the App Attest capability; Google Cloud project with the Play Integrity API and a service account JSON; npm org or user with trusted publishing (OIDC) for this repo. | A6, B-tasks, C7 |
| O8 | **Devices**: one physical iPhone (iOS 14+) and one physical Android phone with Play Store and Play Services. | B4, B6, E5, C8 |

If an owner decision is not made when its task starts, the executor uses the default given in that task and records a `Ruling:` line.

## Rulings in this plan (decided here, not in the spec)

- **R7 Client IP for rate limiting:** the middleware computes the client IP from `config.trustProxy` with `proxy-addr` (the package Express uses for `req.ip`). `trustProxy: false` (the default) uses the socket address. Reason: `config.trustProxy` is a frozen K12 field, and a library must not change the app's `trust proxy` setting. Cost if wrong: an app behind a proxy that sets only `app.set("trust proxy")` must also set `config.trustProxy`. The integration guide (C5) documents this.
- **R8 Dependency errors:** `attest-core` exports `class AttestDependencyError extends Error`. A verifier hook throws it for network, timeout or quota failures. `verifyIosAttestation`, `verifyIosAssertion` and `verifyAndroidToken` rethrow it instead of mapping it to `SIGNATURE_INVALID`, so S7 gives 503 with `cause: "dependency_failed"`. Any other hook error still gives `SIGNATURE_INVALID` plus `proof_rejected`.
- **R9 Store contract suite:** one shared suite, `test-support/store-contract.ts` at the repo root. It runs against the memory store and the Redis store. It is test code and is not published.
- **R10 Rate-limit defaults** (new optional K12 field `rateLimits`):
  - `challengePerIpPerMinute: 120`
  - `registerPerIpPerMinute: 30`
  - `registerPerKeyIdPerHour: 10`
- **R11 iOS testable core:** a SwiftPM package `packages/attest-native/ios/AttestKit` holds `AttestHashing.swift`, `KeyStore.swift` and `ChallengeClient.swift`. The podspec compiles the same files. `swift test` runs on macOS without Xcode projects, and it is also the B9 iOS vector harness.
- **R12 Android testable core:** `AttestHashing.kt` and `ChallengeClient.kt` use only JDK APIs (`HttpURLConnection`, `org.json`). JVM unit tests use the JDK `com.sun.net.httpserver.HttpServer` as the HTTP stub, so no extra test dependencies are needed except `junit` and `org.json` (B9).

## Global Constraints

- Node `24.x` (`.nvmrc`), `engines.node >= 24` in each server package. ESM-only, with the exports conditions `types`, `import` and `default` (K14).
- pnpm `9.15.0` via `packageManager`. TypeScript strict. No `node:` imports in `attest-core/src` (the CI check exists).
- Every non-2xx attest body is `{ error, reasons }` (K1). Callbacks never change a response (O1). Fail closed (K2).
- Public names in SPEC §7 are frozen. A change to them updates SPEC §7 in the same commit and adds a line to the changeset.
- React Native `>= 0.76`, new architecture. iOS 14+. Android: JDK 17, `minSdk` from `rootProject.ext` with a default of 24.
- Client timeouts: connect and read 10 s. Google decode timeout: 5 s. Android token age: `maxTokenAgeSec` default 60, future skew 10 s.
- Error codes (B6): `E_NOT_CONFIGURED`, `E_UNSUPPORTED`, `E_NONCE_HTTP_<n>`, `E_NONCE_TIMEOUT`, `E_ATTEST_REJECTED`, `E_KEY_INVALID`, `E_KEYCHAIN`, `E_INTEGRITY_<code>`. Error messages never contain a URL.
- Coverage for each server package: lines 90, functions 90, branches 85, statements 90.
- Each package task appends its line to one changeset, `.changeset/v1-vol2.md` (major for every package it touches). Use the exact changeset text given in the task.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Spoofed `X-Forwarded-For` with `trustProxy: false`.** The rate limiter must key on the socket address, so changing the header must not reset the limit. Test in A3.
2. **`attestFetch` with a body that is not a string, `ArrayBuffer` or `Uint8Array`** (a `Blob`, `FormData` or `ReadableStream`). It must reject with `E_UNSUPPORTED` before anything is signed or sent; it must never send unsigned bytes. Test in B1.
3. **`baseUrl` with a path prefix** (`https://api.example.com/v1`). The challenge URL and the hashed PATH must both include `/v1`, exactly as the server sees `req.originalUrl`. Test in B1, B3 and B5.
4. **Two concurrent `attest()` calls** (two screens on app start). Only one registration may go out. The second call waits for the first and shares its result. Test in B1 (JS) and B4 (iOS).
5. **A non-ASCII path through `attestFetch`** (`/pay/café x?to=a%2Fb&n=1`; the query is sent as the caller encoded it). The client PATH must equal the K8 vector's percent-encoded form, byte for byte. Test in B1 with the `encoded-path-query` vector.

---

# Part A — Server

### Task A0: Phase 2 leftovers

**Files:**
- Modify: `packages/attest-middleware-express/src/middleware.ts`, `src/body.ts`
- Modify: `packages/attest-core/src/schemas.ts`
- Modify: `docs/architecture.md`, `docs/future-roadmap.md`
- Test: `packages/attest-middleware-express/src/body.test.ts`, `src/observability.test.ts`; `packages/attest-core/src/schemas.test.ts`

**Interfaces:** No new names.

- [ ] **Step 1: Write the failing tests**
```ts
// observability.test.ts
it("invalid JSON after allow emits no verdict event and answers 400", ...);   // onVerdict not called
// body.test.ts
it("a client abort mid-upload does not call onError", ...);                    // req.destroy() after first chunk → onError not called
it("bodyTimeoutMs: 0 throws at construction", ...);                           // TypeError /timeoutMs/
it.each(["null", "1", "\"s\""])("JSON primitive %s after allow gives 400 invalid_request", ...);
// schemas.test.ts
it("apple.teamId with a dot is rejected", ...);                                // { teamId: "A.B", bundleId: "c" } → throws /teamId/
```
- [ ] **Step 2: Run them and make sure they fail.** Run: `pnpm turbo run test --filter=attest-middleware-express --filter=attest-core`. Expected: FAIL (5 groups).
- [ ] **Step 3: Implement.**
  - In `verifyHandler`, call `populateJsonBody` before `emitVerdict` on the allow path. A parse failure sends 400 without an event.
  - In `rawBodyCapture.onStreamError`, skip the callback when `req.aborted` is true or `(err as NodeJS.ErrnoException).code === "ECONNRESET"`.
  - `timeoutMs` must be `> 0`. `limitBytes` stays `>= 0`.
  - `populateJsonBody` accepts only an object or an array.
  - `teamId` regex: `/^[^.]+$/`.
- [ ] **Step 4: O5.**
  - If the owner chose "deny", change `evaluatePolicy` in `attest-core/src/policy.ts`: an untrusted verdict whose `device !== "unverified"` gives `deny`. Add a test `it("an untrusted verdict with only soft reasons is denied even under onFail(allow)")`, and update SPEC §7.7 in the same commit.
  - If no decision has been made, keep R6 and record a `Ruling:` line.
- [ ] **Step 5: Docs.** Fix the stale lines:
  - `docs/architecture.md`: bank-server `appleHooks`; registration now answers 403 `{error, reasons}`, not 401 `reason`; the "memory mutex chain" line.
  - `docs/future-roadmap.md:51`: `compareAndSetCounter` becomes `advanceCounter`.
- [ ] **Step 6: Run** `pnpm turbo run build test typecheck`. Expected: PASS.
- [ ] **Step 7: Changeset and commit.** Changeset line: `- Phase 2 leftovers: no onVerdict for an invalid-JSON 400; client aborts are not reported to onError; bodyTimeoutMs must be > 0; JSON bodies must be an object or array; apple.teamId may not contain a dot.` Commit: `fix(A0): phase 2 review leftovers`.

### Task A1: M3 — memory store eviction, cap and shared store contract

**Files:**
- Create: `test-support/store-contract.ts` (R9)
- Modify: `packages/attest-store-memory/src/memory-store.ts`
- Test: `packages/attest-store-memory/src/memory-store.test.ts`

**Interfaces:**
- Produces:
  - `runStoreContract(name: string, make: () => Promise<{ store: AttestStore; close(): Promise<void> }>): void`. It registers a `describe` block.
  - `new MemoryAttestStore(opts?: { maxNonces?: number /* 100_000 */; sweepIntervalMs?: number /* 60_000 */ })` and `close(): void`, which clears the sweep timer.
- Store semantics that both stores must meet. These extend K9–K11:
  - After the TTL, `consumeNonce` returns `"expired"`, not `"unknown"`, for at least 2 × TTL (a tombstone).
  - `putNonce` with a `ttlSec` that is not a positive integer throws a `TypeError`.

- [ ] **Step 1: Write the contract suite.** It covers every K9–K11 test from `memory-store.test.ts` (purpose, no overwrite, full record, max counter, unknown key, 100 parallel consumes, 20 parallel saves, 100 parallel advances), plus:
```ts
it("an expired nonce reports expired, not unknown", ...);          // putNonce(n, 1, "assert"); wait 1100 ms; consume → "expired"
it("ttlSec must be a positive integer", ...);                      // 0, -1, 1.5, NaN → TypeError
```
  `memory-store.test.ts` calls `runStoreContract("memory", ...)` and adds:
```ts
it("putNonce above maxNonces throws", ...);                        // maxNonces: 2 → third putNonce rejects
it("the sweep removes expired entries", ...);                      // fake timers; size drops after sweepIntervalMs + 2×TTL
```
- [ ] **Step 2: Run them and make sure they fail.** Run: `pnpm turbo run test --filter=attest-store-memory`. Expected: FAIL (expired, ttl validation, cap, sweep).
- [ ] **Step 3: Implement.**
  - A swept tombstone lives until `expiresAt + ttl`.
  - The sweep uses `setInterval(...).unref()`.
  - The cap counts live entries plus tombstones.
  - The class doc comment says "one process, development and tests only".
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Changeset and commit.** Changeset line: `- M3 memory store: expired nonces report "expired"; ttlSec validated; maxNonces cap (100 000) and a 60 s sweep; close().` Commit: `feat(M3): memory store eviction and shared store contract`.

### Task A2: M3 — Redis store hardening

**Files:**
- Modify: `packages/attest-store-redis/src/redis-store.ts`, `src/lua.ts`
- Test: `packages/attest-store-redis/src/redis-store.int.test.ts` (it becomes `runStoreContract("redis", ...)`), `src/redis-store.test.ts`

**Interfaces:**
- Consumes: A1 `runStoreContract`.
- Produces:
  - `new RedisAttestStore(redis: Redis, opts?: { prefix?: string /* "attest:" */; keyTtlSec?: number })`. This replaces the positional `prefix`.
  - Key names are `${prefix}{attest}:nonce:<n>` and `${prefix}{attest}:key:<id>`. The hash tag keeps them in one Cluster slot.
- Behaviour:
  - Scripts are registered with `redis.defineCommand` (`attestConsume`, `attestSaveKey`, `attestAdvance`). This replaces `evalScript` and the phase 2 NOSCRIPT fallback.
  - Every `multi().exec()` result is checked, and the first command error is thrown.
  - In Lua, TTL `-1` counts as expired.
  - A consumed or expired nonce keeps a tombstone for 2 × TTL.
  - `keyTtlSec` sets `EXPIRE` on key records.

- [ ] **Step 1: Write the failing tests.** Unit tests with a fake client:
```ts
it("registers the three scripts with defineCommand", ...);
it("throws when an exec() command result is an error", ...);       // multi().exec() → [[new Error("OOM"), null], ...] → rejects /OOM/
it("keyTtlSec sets an expiry on saveKey", ...);
it("rejects a prefix option without a trailing colon", ...);       // TypeError
```
  The integration file runs `runStoreContract("redis", ...)`, gated by `REDIS_URL`.
- [ ] **Step 2: Run** `pnpm turbo run test --filter=attest-store-redis`. Expected: FAIL. Then run `REDIS_URL=redis://localhost:6379 pnpm --filter attest-store-redis test`; it may be skipped locally, and C4 runs it in CI.
- [ ] **Step 3: Implement.** Document the Cluster hash tag in the class doc comment.
- [ ] **Step 4: Run** both commands. Expected: PASS. The contract passes against Redis 7 in CI (C4 `redis` job).
- [ ] **Step 5: Changeset and commit.** Changeset line: `- M3 Redis store: options object ({ prefix, keyTtlSec }); keys use the {attest} hash tag (Cluster-safe); scripts via defineCommand; exec() errors surface; expired nonces report "expired".` Commit: `feat(M3): Redis store hardening and contract suite`.

### Task A3: M3 — rate limiting

**Files:**
- Modify: `packages/attest-middleware-express/src/rate-limit.ts`, `src/types.ts`, `src/middleware.ts`, `src/index.ts`, `package.json` (add `proxy-addr` and `@types/proxy-addr`)
- Modify: `packages/attest-core/src/schemas.ts` (add `rateLimits`, R10)
- Create: `packages/attest-store-redis/src/rate-limit.ts`; `test-support/rate-limiter-contract.ts`
- Test: `packages/attest-middleware-express/src/rate-limit.test.ts`; Redis via the contract

**Interfaces:**
- Produces:
  - `interface RateLimiter { hit(key: string, limit: number, windowSec: number): Promise<boolean> }`. `true` means allowed. This replaces `check(key)`.
  - `new InMemoryRateLimiter(opts?: { maxKeys?: number /* 10_000 */ })`. It evicts expired windows, and the oldest key when it is full.
  - `new RedisRateLimiter(redis: Redis, opts?: { prefix?: string })`, a fixed window with `INCR` plus `EXPIRE NX`, in one Lua script defined with `defineCommand`.
  - `runRateLimiterContract(name, make)`.
  - `config.rateLimits?: { challengePerIpPerMinute: number; registerPerIpPerMinute: number; registerPerKeyIdPerHour: number }`, with the R10 defaults.
- Rules:
  - Client IP: `proxyaddr(req, proxyaddr.compile(config.trustProxy))` (R7). `trustProxy: false` gives the socket address.
  - Keys: `challenge:ip:<ip>`, `register:ip:<ip>` and `register:key:<keyId>`. A limit hit gives 429 `rate_limited`.

- [ ] **Step 1: Write the failing tests**
```ts
it("challenge is limited per IP", ...);                                    // limit 2 → 3rd GET 429
it("a spoofed X-Forwarded-For does not reset the limit with trustProxy false", ...);   // Review Focus 1
it("trustProxy true keys by the first untrusted X-Forwarded-For hop", ...);
it("POST /attest is limited per IP and per keyId", ...);
it("the memory limiter evicts when maxKeys is reached", ...);
// contract: limit per window; new window after windowSec (wait 1100 ms with windowSec 1); separate keys are independent
```
- [ ] **Step 2: Run** `pnpm turbo run test --filter=attest-middleware-express --filter=attest-store-redis`. Expected: FAIL.
- [ ] **Step 3: Implement.** If O3 says Express 5: `proxy-addr` works with both versions, and nothing else changes here.
- [ ] **Step 4: Run** the same command. Expected: PASS. Update SPEC §7.4 (rate-limit rows) and §7.8 (`rateLimits`) in the same commit.
- [ ] **Step 5: Changeset and commit.** Changeset line: `- M3 rate limiting: RateLimiter is { hit(key, limit, windowSec) }; InMemoryRateLimiter with eviction; RedisRateLimiter; client IP from config.trustProxy; POST /attest limited per IP and keyId; config.rateLimits.` Commit: `feat(M3): rate limiter interface, Redis limiter, trustProxy keying`.

### Task A4: A5 — Apple environment and validation category

**Files:**
- Modify: `packages/attest-apple/src/verifier.ts`, `packages/attest-middleware-express/src/middleware.ts` (registration), `src/verify.ts`
- Test: `packages/attest-apple/src/verifier.test.ts`, `packages/attest-middleware-express/src/store-contract.test.ts`

**Interfaces:**
- Consumes: K11 `AttestKeyRecord.validationCategory`; config `apple.allowedValidationCategories`.
- Produces:
  - `verifyIosAttestation(...)` success result gains `validationCategory?: number`.
  - `AppleVerifierConfig` gains `allowedValidationCategories: number[]`.
  - A category that is not allowed gives `{ ok: false, reason: "ENVIRONMENT_MISMATCH" }`.

- [ ] **Step 1: Find the category source.**
  - Read node-app-attest 2.2 `verifyAttestation`: its return value and whether it passes `authenticatorExtensions`. Read Apple's "Validating apps that connect to your server" for the field that carries the category.
  - Record what you found as a `Ruling:` line.
  - If node-app-attest does not expose the field, parse it from the attestation's authenticator data in `attest-apple/src/category.ts` (pure function, unit-tested against E5's fixture).
  - If Apple provides no category in the attestation, stop and report to the owner. Do not guess.
- [ ] **Step 2: Write the failing tests**
```ts
it("a development-environment key is rejected when allowDevelopmentEnvironment is false", ...);   // ENVIRONMENT_MISMATCH
it("a category not in allowedValidationCategories is rejected", ...);                            // [4] and category 2 → ENVIRONMENT_MISMATCH
it("registration stores validationCategory in the key record", ...);
it("an assertion with a stored development key in a production config gives ENVIRONMENT_MISMATCH", ...);
```
- [ ] **Step 3: Run** `pnpm turbo run test --filter=attest-apple --filter=attest-middleware-express`. Expected: FAIL.
- [ ] **Step 4: Implement.**
  - The production default is `[4]`. Use O4 when it is decided; otherwise keep `[4]` and record a `Ruling:` line.
  - SPEC §7.8 documents UAT `[2, 4]`.
- [ ] **Step 5: Run** the same command. Expected: PASS. The E5 recorded-fixture tests are added in Task E5.
- [ ] **Step 6: Changeset and commit.** Changeset line: `- A5: registration stores validationCategory and enforces apple.allowedValidationCategories (default [4]); development keys are rejected at assertion time unless allowed.` Commit: `feat(A5): enforce Apple environment and validation category`.

### Task A5: A7 — Android token freshness

**Files:**
- Modify: `packages/attest-google/src/verifier.ts`; `packages/attest-core/src/schemas.ts` (`google.maxTokenAgeSec`)
- Test: `packages/attest-google/src/verifier.test.ts`

**Interfaces:**
- Produces:
  - `GoogleVerifierConfig` gains `maxTokenAgeSec: number` (schema: int, 1–600, default 60).
  - `verifyAndroidToken(hooks, config, input & { nowMs?: number })`, where `nowMs` defaults to `Date.now()`.
- Rule:
  - Older than `maxTokenAgeSec`, or more than 10 s in the future, gives `TOKEN_EXPIRED` (hard) and `trusted: false`.
  - A missing or non-numeric `timestampMillis` gives `TOKEN_EXPIRED`.

- [ ] **Step 1: Write the failing tests**
```ts
it.each([
  [-60_000, true], [-60_001, false], [10_000, true], [10_001, false],
])("token age offset %i ms → fresh %s", ...);                       // offset = timestampMillis - nowMs
it("a missing timestampMillis gives TOKEN_EXPIRED", ...);
```
- [ ] **Step 2: Run** `pnpm turbo run test --filter=attest-google`. Expected: FAIL.
- [ ] **Step 3: Implement.** The check runs after the hash and package checks; reasons collect in order.
- [ ] **Step 4: Run** `pnpm turbo run build test typecheck`. Expected: PASS. Update SPEC §7.5 (Android mapping) and §7.8 (`maxTokenAgeSec`).
- [ ] **Step 5: Changeset and commit.** Changeset line: `- A7: Android tokens older than google.maxTokenAgeSec (default 60) or >10 s in the future give TOKEN_EXPIRED.` Commit: `feat(A7): Android token freshness`.

### Task A6: A8 — Google decoder and dependency errors (R8)

**Files:**
- Create: `packages/attest-google/src/google-api.ts`; `packages/attest-core/src/errors.ts`
- Modify: `packages/attest-google/src/verifier.ts`, `src/index.ts`, `package.json` (optional peer `@googleapis/playintegrity`); `packages/attest-apple/src/verifier.ts`
- Test: `packages/attest-google/src/google-api.test.ts`, `packages/attest-middleware-express/src/observability.test.ts`

**Interfaces:**
- Produces:
  - `class AttestDependencyError extends Error`, exported from `attest-core`.
  - `createGoogleApiDecodeHooks(opts: { credentials: object | string; packageName: string; timeoutMs?: number /* 5000 */; client?: PlayIntegrityClientLike }): GoogleDecodeHooks`. `client` is for tests. Otherwise the decoder does `await import("@googleapis/playintegrity")` and builds `playintegrity({ version: "v1", auth })` with `GoogleAuth({ credentials, scopes: ["https://www.googleapis.com/auth/playintegrity"] })`.
  - `PlayIntegrityClientLike = { v1: { decodeIntegrityToken(p: { packageName: string; requestBody: { integrityToken: string } }, o: { timeout: number }): Promise<{ data: { tokenPayloadExternal?: PlayIntegrityPayload } }> } }`
- Rules:
  - An HTTP 400 from Google throws a plain `Error`, which gives `SIGNATURE_INVALID`.
  - A timeout, a network error, HTTP 429 or 5xx, or a missing peer throws `AttestDependencyError`, which gives 503 `dependency_failed`.
  - All three verifiers rethrow `AttestDependencyError`.

- [ ] **Step 1: Write the failing tests**
```ts
it("returns tokenPayloadExternal from the client", ...);
it("an HTTP 400 maps to SIGNATURE_INVALID", ...);
it.each([429, 500, 503])("HTTP %i throws AttestDependencyError", ...);
it("a timeout throws AttestDependencyError", ...);
it("a missing @googleapis/playintegrity throws AttestDependencyError naming the package", ...);
// middleware observability.test.ts
it("a dependency error in a verifier hook gives 503 with cause dependency_failed", ...);
```
- [ ] **Step 2: Run** `pnpm turbo run test --filter=attest-google --filter=attest-middleware-express`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The README note goes in C5: "a custom decoder must never decode the JWS payload without verification".
  - `bank-server` wires `createGoogleApiDecodeHooks` when `GOOGLE_APPLICATION_CREDENTIALS_JSON` is set.
- [ ] **Step 4: Run** `pnpm turbo run build test typecheck`. Expected: PASS. The manual real-token run is in Task E5.
- [ ] **Step 5: Changeset and commit.** Changeset line: `- A8: createGoogleApiDecodeHooks (optional peer @googleapis/playintegrity, 5 s timeout). New AttestDependencyError: verifier hooks throw it for network/quota failures, which give 503 instead of SIGNATURE_INVALID.` Commit: `feat(A8): Google Play Integrity decoder and AttestDependencyError`.

---

# Part B — React Native client

All B-tasks keep the JS API in SPEC §7.1. B1 changes only JS and can start before B2–B6.

### Task B1: B5, B6 (JS), B8 (JS) — `attestFetch`, error codes, lazy TurboModule

**Files:**
- Modify: `packages/attest-native/src/index.tsx`, `src/NativeAttest.ts`, `package.json` (`codegenConfig`, `peerDependencies.react-native: ">=0.76"`, test `exclude` for bob)
- Create: `src/errors.ts`, `src/queue.ts`, `src/attestFetch.ts`
- Delete: `src/http.ts`, `src/placeholder.test.ts`
- Test: `src/attestFetch.test.ts`, `src/errors.test.ts` (Vitest, with `vi.mock("./NativeAttest")`)

**Interfaces:**
- Produces (exported from `index.tsx`):
  - `class AttestError extends Error { code: AttestErrorCode }`
  - `type AttestErrorCode = "E_NOT_CONFIGURED" | "E_UNSUPPORTED" | "E_NONCE_TIMEOUT" | "E_ATTEST_REJECTED" | "E_KEY_INVALID" | "E_KEYCHAIN" | \`E_NONCE_HTTP_${number}\` | \`E_INTEGRITY_${string}\``
  - `toAttestError(e: unknown): AttestError` maps a native rejection's `code` into an `AttestError`.
  - `AttestClient.configure(opts)` checks in JS that `mode ∈ {"real","mock"}` and that `baseUrl` is http(s) with no trailing `/`; otherwise it throws `E_NOT_CONFIGURED`.
  - `AttestClient.attest(): Promise<void>`: concurrent callers share one in-flight promise (Review Focus 4).
  - `AttestClient.resetKey(): Promise<void>`.
  - `AttestClient.attestFetch(input: string | URL, init?: Omit<RequestInit, "body"> & { body?: string | ArrayBuffer | Uint8Array }): Promise<Response>`.
  - `getAttestModule(): Spec` (lazy `TurboModuleRegistry.getEnforcing<Spec>("Attest")`, cached). Importing `index.tsx` never throws.
- Native Spec (`NativeAttest.ts`, codegen `RNAttestSpec`):
  - adds `resetKey(): Promise<void>`
  - removes `computeHashHex` from the public client; it stays in Spec for tests only, as `computeHashHexForTest`
- `attestFetch` algorithm (B5):
  1. URL: a `URL` object, or a string with a scheme (`/^[a-z][a-z0-9+.-]*:/i`), is used as-is. A string that starts with `/` becomes `new URL(baseUrl + input)`, so a `baseUrl` path prefix is kept (`new URL("/pay", ".../v1/")` would drop `/v1`). Any other string becomes `new URL(input, baseUrl + "/")`. PATH = `url.pathname + url.search` (K8), and the request goes to exactly `url.href`, so the bytes signed are the bytes sent. Method = `(init.method ?? "GET").toUpperCase()`. Body bytes: a string as UTF-8, `ArrayBuffer`/`Uint8Array` as-is, absent as empty. Any other body type rejects with `E_UNSUPPORTED`. For `GET` and `HEAD`, the empty bytes are signed and the `fetch` init has no `body` key at all (the RN fetch polyfill and Node reject a GET/HEAD with any body, even `""`); a non-empty body on `GET` or `HEAD` rejects with `E_UNSUPPORTED` before anything is signed or sent.
  2. Run step 3 in a FIFO queue (`queue.ts`, one queue per client).
  3. `attestHeaders = await signRequest({ method, path, body: bytes })`; `const h = new Headers(init.headers); for (const [k, v] of Object.entries(attestHeaders)) h.set(k, v);` (this keeps caller headers given as a `Headers`, an array of pairs or a record); `const { body: _ignored, ...rest } = init;` then `fetch(url.href, { ...rest, headers: h, ...(sendsBody ? { body: bytes } : {}) })`, where `sendsBody` is false for `GET`/`HEAD`; spreading `init` directly would carry a caller's `body: ""` back into a GET.
  4. A 401 whose JSON `error === "attest_key_unknown"`, or a sign rejection with `E_KEY_INVALID`, runs `resetKey()`, then `attest()`, then steps 3–4 once more. It does not recover a second time; the second response or error is returned as-is.

- [ ] **Step 1: Write the failing tests**
```ts
it("signs and sends the same bytes", ...);                            // fake native records body; fetch receives identical Uint8Array
it("PATH is pathname + search, percent-encoded (K8 vector)", ...);    // "/pay/café x?to=a%2Fb&n=1" → "/pay/caf%C3%A9%20x?to=a%2Fb&n=1"; the query is sent as the caller encoded it (K8: never re-encode) — Review Focus 5
it.each(["GET", "HEAD"])("%s signs empty bytes and sends no body", ...);   // fetch init has no body key, also when the caller passed body: ""
it("GET with a non-empty body rejects E_UNSUPPORTED and sends nothing", ...);
it.each(["Headers", "array", "record"])("caller headers given as %s are kept beside the attest headers", ...);
it("an absolute URL input is used as-is", ...);
it("a relative input without a leading / resolves under baseUrl", ...);  // baseUrl ".../v1", input "pay?x=1" → PATH "/v1/pay?x=1"
it("baseUrl with a path prefix is kept in PATH", ...);               // baseUrl ".../v1", input "/pay" → PATH "/v1/pay" — Review Focus 3
it("requests are signed and sent in FIFO order", ...);
it("401 attest_key_unknown → resetKey, attest, one retry", ...);
it("a second 401 is returned, with no second recovery", ...);
it("E_KEY_INVALID from signRequest triggers recovery once", ...);
it.each(["blob", "formdata", "stream"])("a %s body rejects E_UNSUPPORTED and sends nothing", ...);  // Review Focus 2
it("two concurrent attest() calls make one native call", ...);         // Review Focus 4
it("configure rejects a bad mode or a non-http baseUrl with E_NOT_CONFIGURED", ...);
it("importing the package does not throw without the native module", ...);
```
- [ ] **Step 2: Run** `pnpm --filter attest-native test`. Expected: FAIL.
- [ ] **Step 3: Implement.** `attestFetch` uses only `globalThis.fetch`.
- [ ] **Step 4: Run** `pnpm turbo run build test typecheck --filter=attest-native`. Expected: PASS.
- [ ] **Step 5: Changeset and commit.** Changeset line: `- B5/B6/B8 (JS): attestFetch (FIFO, exact bytes, K8 PATH, one KEY_UNKNOWN recovery), resetKey, AttestError codes, configure validation, lazy TurboModule (codegen RNAttestSpec), react-native >= 0.76.` Commit: `feat(B5): attestFetch, error codes, lazy TurboModule`.

### Task B2: B8 (native) — TurboModule wiring on both platforms

**Files:**
- Modify: `packages/attest-native/ios/AttestModule.m` (becomes `AttestModule.mm`, an ObjC++ shim that conforms to `NativeRNAttestSpec` and forwards to Swift), `ios/AttestModule.swift`, `attest-native.podspec`
- Modify: `android/src/main/java/com/attestnative/AttestModule.kt` (extends `NativeRNAttestSpec`), `AttestPackage.kt` (`BaseReactPackage`), `android/build.gradle`
- Test: build of `examples/bank-host`

**Interfaces:**
- Consumes: B1 Spec.
- Produces: native classes whose method signatures match `Spec` exactly, including `resetKey`. The method bodies stay as they are until B4 and B6.

- [ ] **Step 1: Build bank-host to see the current failure.** Run `pnpm demo:pod-install && xcodebuild -workspace examples/bank-host/ios/BankHost.xcworkspace -scheme BankHost -sdk iphonesimulator build` and `cd examples/bank-host/android && ./gradlew assembleDebug`, with `newArchEnabled=true` and `RCT_NEW_ARCH_ENABLED=1`. Expected: FAIL (no codegen spec).
- [ ] **Step 2: Implement.**
  - Gradle uses `rootProject.ext` for `compileSdkVersion`, `minSdkVersion` (default 24) and `targetSdkVersion`. Remove the `buildscript` classpath. Add `consumer-rules.pro`.
  - The podspec uses `install_modules_dependencies(s)`.
- [ ] **Step 3: Run** both builds again. Expected: PASS. Then launch on the simulator and emulator and call `AttestClient.isSupported()` from the bank-host debug screen; expect no crash.
- [ ] **Step 4: Commit.** `feat(B8): TurboModule codegen wiring on iOS and Android`.

### Task B3: B2, B4, B9 (iOS) — AttestKit SwiftPM package (R11)

**Files:**
- Create: `packages/attest-native/ios/AttestKit/Package.swift` (library `AttestKit`, test target `AttestKitTests`, platforms `.iOS(.v14), .macOS(.v12)`)
- Move: `ios/AttestHashing.swift` → `ios/AttestKit/Sources/AttestKit/AttestHashing.swift`
- Create: `Sources/AttestKit/KeyStore.swift`, `Sources/AttestKit/ChallengeClient.swift`, `Sources/AttestKit/AttestKitError.swift`
- Create: `Tests/AttestKitTests/HashVectorTests.swift`, `KeyStoreTests.swift`, `ChallengeClientTests.swift`
- Modify: `attest-native.podspec` (`source_files` includes `ios/AttestKit/Sources/**/*.swift`)

**Interfaces:**
- Produces:
  - `protocol KeyStore { func load() throws -> String?; func save(_ keyId: String) throws; func delete() throws }`
  - `final class KeychainKeyStore: KeyStore`: service `"attest-native"`, account `"attestKeyId"`, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`. Every `OSStatus` other than success or `errSecItemNotFound` throws `AttestKitError.keychain(status)`. A `UserDefaults` marker `"attest-native.installed"` that is missing on `load()` deletes the stale item and returns `nil` (reinstall detection).
  - `final class ChallengeClient { init(baseURL: URL, session: URLSession = .shared); func fetch(purpose: String) async throws -> String }`:
    - 10 s request timeout; 2xx only; JSON `nonce` read with `JSONSerialization`
    - one retry on a `URLError` whose code is transport-level (not after any response)
    - `URLError.timedOut` → `.nonceTimeout`; status `n` → `.nonceHTTP(n)`
  - `enum AttestKitError: Error { case keychain(OSStatus), nonceTimeout, nonceHTTP(Int), keyInvalid, attestRejected, unsupported, notConfigured; var code: String }`. The B6 codes; no message contains a URL.

- [ ] **Step 1: Write the failing tests** (`swift test --package-path packages/attest-native/ios/AttestKit`)
```swift
func testAllHashVectors()            // reads ../../../../test-vectors/hashing.json; 22 vectors match (B9)
func testSaveLoadDelete()            // KeychainKeyStore round trip
func testReinstallClearsStaleKey()   // remove UserDefaults marker → load() == nil and item deleted
func testFetchUsesPurposeAndPrefix() // URLProtocol stub; baseURL ".../v1" → GET /v1/attest/challenge?purpose=attest (Review Focus 3)
func testNon2xxGivesNonceHTTP()      // 503 → .nonceHTTP(503), code "E_NONCE_HTTP_503"
func testTimeoutGivesNonceTimeout()
func testOneRetryOnTransportError()  // first request fails with .networkConnectionLost, second succeeds
func testNoRetryAfterResponse()      // 500 → one request only
func testErrorTextHasNoURL()
```
- [ ] **Step 2: Run** the command. Expected: FAIL (no package).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the command. Expected: PASS, with 22 vectors.
- [ ] **Step 5: Commit.** `feat(B2,B4,B9): AttestKit SwiftPM core with key store, challenge client and hash vectors`.

### Task B4: B1, B2, B7 (iOS) — registration, signing, mock gate

**Files:**
- Modify: `packages/attest-native/ios/AttestModule.swift`
- Create: `ios/AttestKit/Sources/AttestKit/Attestor.swift`, `Tests/AttestKitTests/AttestorTests.swift`

**Interfaces:**
- Consumes: B3 `KeyStore`, `ChallengeClient`, `AttestKitError`; B2 native Spec.
- Produces:
  - `protocol AppAttestService { var isSupported: Bool { get }; func generateKey() async throws -> String; func attestKey(_ keyId: String, clientDataHash: Data) async throws -> Data; func generateAssertion(_ keyId: String, clientDataHash: Data) async throws -> Data }`
  - `struct DCAppAttestServiceAdapter: AppAttestService`, which maps `DCError.invalidKey` to `AttestKitError.keyInvalid`.
  - `actor Attestor { init(service:keyStore:challenges:register:); func attest() async throws; func sign(method:path:body:) async throws -> [String: String]; func reset() async throws }`, where `register: (keyId, attestationB64, nonce) async throws -> Void` does `POST /attest` and expects 204 (other statuses → `.attestRejected`).
- Rules:
  - `attest()` follows B1 steps 1–6: stored keyId → return; `purpose=attest`; `clientDataHash = SHA256(UTF8(nonce))`; save the keyId only after 204; on failure, delete the key and throw. Concurrent `attest()` calls share one task (Review Focus 4).
  - `sign()`: assert nonce; `clientHash` per SPEC §7.2; headers `X-Attest-Platform: ios`, `X-Attest-Nonce`, `X-Attest-Key-Id`, `X-Attest-Assertion` (base64). No key → `.keyInvalid`.
  - B7: `#if DEBUG` guards the mock branch. In release, `configure(mode: "mock")` rejects `E_UNSUPPORTED`.
  - A Keychain error never falls back to `unverified`. `unverified` headers are sent only when `isSupported` is false.

- [ ] **Step 1: Write the failing tests** (fake `AppAttestService`, in-memory `KeyStore`, stub `register`)
```swift
func testAttestRegistersOnceAndStoresAfter204()
func testSecondAttestMakesNoNetworkCall()
func testRegistrationFailureDeletesKeyAndThrowsAttestRejected()
func testConcurrentAttestSharesOneRegistration()
func testSignProducesSpecHeaders()       // hash matches AttestHashing for the same input
func testInvalidKeyMapsToKeyInvalid()
func testKeychainErrorIsNotUnverified()
```
- [ ] **Step 2: Run** `swift test --package-path packages/attest-native/ios/AttestKit`. Expected: FAIL.
- [ ] **Step 3: Implement** `Attestor`, and make `AttestModule.swift` a thin adapter (promise ↔ async, `AttestKitError.code` → reject code).
- [ ] **Step 4: Run** the tests. Expected: PASS. Then do a release-configuration build of bank-host on the simulator: mock must reject with `E_UNSUPPORTED` (B7). Record the result in the commit body.
- [ ] **Step 5: Device check (O8).** On a real iPhone with bank-host and bank-server (real mode, development environment):
  - `attest()` registers once, and the server key record has `environment: "development"`
  - a second `attest()` makes no request
  - a protected request gives 200
  - after a reinstall, the app registers again
- [ ] **Step 6: Changeset and commit.** Changeset line: `- B1/B2/B7 (iOS): real App Attest registration and assertions, Keychain storage with reinstall detection, stable error codes, mock only in debug builds.` Commit: `feat(B1): iOS registration, signing and debug-only mock`.

### Task B5: B3, B4, B7, B9 (Android) — Play Integrity Standard API

**Files:**
- Modify: `packages/attest-native/android/src/main/java/com/attestnative/AttestModule.kt`, `android/build.gradle` (add `com.google.android.play:integrity:1.4.0`, `testImplementation junit:junit:4.13.2`, `testImplementation org.json:json:20240303`)
- Create: `ChallengeClient.kt`, `IntegrityTokens.kt`, `AttestErrors.kt`
- Test: `android/src/test/java/com/attestnative/AttestHashingTest.kt` (all vectors), `ChallengeClientTest.kt`, `IntegrityTokensTest.kt`

**Interfaces:**
- Produces:
  - `class ChallengeClient(baseUrl: String, timeoutMs: Int = 10_000) { fun fetch(purpose: String): String }` (`HttpURLConnection`, 2xx only, `JSONObject`, one retry on `IOException` before a response, `disconnect()` in `finally`, throws `AttestException("E_NONCE_HTTP_<n>")` or `AttestException("E_NONCE_TIMEOUT")`)
  - `interface TokenProvider { fun request(requestHashB64: String): String }`
  - `class IntegrityTokens(prepare: () -> TokenProvider) { fun token(requestHashB64: String): String }`. It caches the provider. On `INTEGRITY_TOKEN_PROVIDER_INVALID` it prepares again once and retries once; other `StandardIntegrityException` codes throw `E_INTEGRITY_<code>`.
  - `class AttestException(val code: String) : Exception(code)`
- Rules:
  - `configure` parses `androidCloudProjectNumber` as `Long`; in real mode a missing or invalid value rejects `E_NOT_CONFIGURED`.
  - `attest()` is idempotent and calls `IntegrityManagerFactory.createStandard(ctx).prepareIntegrityToken(PrepareIntegrityTokenRequest.builder().setCloudProjectNumber(n).build())`.
  - `signRequest` fetches the nonce outside any lock, computes `base64NoWrap(clientHash)` and sends the token in `X-Attest-Token`.
  - `isSupported` uses `GoogleApiAvailability.isGooglePlayServicesAvailable`.
  - Remove the placeholder token and the sign mutex.
  - B7: mock only when `ApplicationInfo.FLAG_DEBUGGABLE` is set; otherwise `E_UNSUPPORTED`.
  - `resetKey` drops the cached provider.

- [ ] **Step 1: Write the failing tests**
```kotlin
@Test fun allHashVectors()                    // ../../test-vectors/hashing.json, 22 vectors (B9)
@Test fun fetchSendsPurposeAndKeepsPrefix()  // HttpServer stub; base ".../v1" → /v1/attest/challenge?purpose=assert (Review Focus 3)
@Test fun non2xxGivesNonceHttp()             // 503 → E_NONCE_HTTP_503
@Test fun timeoutGivesNonceTimeout()
@Test fun retriesOnceBeforeAnyResponse()
@Test fun providerInvalidPreparesOnceAndRetries()
@Test fun secondProviderInvalidThrowsIntegrityCode()
```
- [ ] **Step 2: Run** `cd examples/bank-host/android && ./gradlew :attest-native:test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the command. Expected: PASS. Then run `./gradlew :app:assembleRelease` and check that mock rejects with `E_UNSUPPORTED` (B7).
- [ ] **Step 5: Device check (O7, O8).** On a real Android phone with bank-server using A6's decoder: a protected request gives 200, and the server log shows a matching `requestHash`.
- [ ] **Step 6: Changeset and commit.** Changeset line: `- B3/B4/B7 (Android): Play Integrity Standard API with provider caching and one re-prepare, robust challenge fetch, stable error codes, mock only in debuggable builds.` Commit: `feat(B3): Android Play Integrity Standard API`.

### Task B6: E5 — recorded device fixtures

**Files:**
- Create: `test-vectors/devices/ios-attestation.json`, `ios-assertions.json`, `android-token.json` (each with `recordedAt`, the inputs, the raw proof and the expected verdict)
- Create: `packages/attest-apple/src/fixtures.test.ts`, `packages/attest-google/src/fixtures.test.ts`
- Modify: `examples/bank-server/src/index.ts` (record mode behind `ATTEST_RECORD_DIR`, development only)

**Interfaces:** Consumes A4, A5, A6, B4, B5.

- [ ] **Step 1: Record (O8).** Run bank-server with `ATTEST_RECORD_DIR`.
  - iOS: 1 attestation and 2 assertions, development environment.
  - Android: 1 token, plus its decoded payload from A6.
  - Remove personal data: the files may contain only the key ID, the public material and the payloads.
- [ ] **Step 2: Write the tests.** `vi.setSystemTime(recordedAt)`.
```ts
it("the recorded attestation verifies with environment development", ...);
it("the recorded assertions verify in order and the counter advances", ...);
it("the recorded development key is rejected by a production config", ...);   // A5 done-when
it("the recorded Android payload maps to the expected verdict", ...);
it("the recorded Android payload is TOKEN_EXPIRED 61 s after recordedAt", ...);
```
- [ ] **Step 3: Run** `pnpm turbo run test --filter=attest-apple --filter=attest-google`. Expected: PASS (fixture tests pass on first run because the code exists; verify each fails when you change one byte of the proof).
- [ ] **Step 4: Commit.** `test(E5): recorded iOS and Android device fixtures`.

---

# Part C — Tooling, packaging, docs and release

### Task C1: T3 — lint and format

**Files:**
- Create: `eslint.config.js` (flat config, `typescript-eslint` recommended-type-checked for `packages/*/src`), `.prettierrc.json`, `.prettierignore`
- Modify: each `packages/*/package.json` (`"lint": "eslint src"`), `examples/bank-host` lint config (Jest globals), root `package.json` (`"format": "prettier --write ."`, `"format:check": "prettier --check ."`)

- [ ] **Step 1: Run** `pnpm lint`. Expected: FAIL (bank-host `'jest' is not defined`; no package lint).
- [ ] **Step 2: Add the config and fix every finding.** No `eslint-disable` without a reason comment. Zero warnings (`--max-warnings 0`).
- [ ] **Step 3: Run** `pnpm lint && pnpm format:check && pnpm turbo run build test typecheck`. Expected: PASS.
- [ ] **Step 4: Commit.** `chore(T3): ESLint flat config and Prettier`.

### Task C2: T4 — packaging (K14, K15)

**Files:**
- Modify: every `packages/*/package.json`; `packages/attest-native/attest-native.podspec`; `packages/attest-middleware-express/src/*` (dynamic import of `attest-apple`/`attest-google` where they are only types today)
- Create: `scripts/pack-smoke.mjs`; a `LICENSE` copy in each package (a `prepack` copy from the root)

**Interfaces:**
- Produces, for each server package:
  - the exports map `{ ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js", "default": "./dist/index.js" } }`
  - `engines.node: ">=24"`, `license` (O2, default `"MIT"`), `description`, `repository` (with `directory`), `homepage`, `keywords`, `sideEffects: false`
  - `files: ["dist", "README.md", "LICENSE"]`, `publishConfig: { access: "public", provenance: true }`
- Package names: from O1. If O1 is not decided, stop before this step and ask; renaming after publishing is breaking.
- `attest-middleware-express`:
  - `express` is a peer dependency (`^4.21 || ^5` or `^4.21`, from O3).
  - `attest-apple` and `attest-google` are optional peers (`peerDependenciesMeta`).
- `attest-google`: `@googleapis/playintegrity` is an optional peer.
- `attest-native`: no test files in `files` or the bob output; `cpp` removed; real `homepage`, `author` and `source` in the podspec.
- `scripts/pack-smoke.mjs`:
  - runs `pnpm -r pack` into a temp dir and installs each tarball into a fresh `npm init -y` project
  - runs `node --input-type=module -e "await import('<name>')"` and `node -e "require('<name>')"` for each server package
  - fails when a tarball has a `*.test.*` file

- [ ] **Step 1: Run** `node scripts/pack-smoke.mjs` (after writing the script). Expected: FAIL. `require` gives `ERR_PACKAGE_PATH_NOT_EXPORTED`, which was seen on Node 24.11 on 2026-12-08.
- [ ] **Step 2: Implement the metadata.** If O1 renames the packages, rename every import, workspace dependency, test, README, SPEC and `examples/*` reference in this same task.
- [ ] **Step 3: Run** `node scripts/pack-smoke.mjs && pnpm turbo run build test typecheck`. Expected: PASS.
- [ ] **Step 4: Changeset and commit.** Changeset line: `- T4/K14: exports gain the default condition (require works on Node 24); engines, license, repository and provenance metadata; express is a peer dependency; optional peers for the platform packages.` Commit: `feat(T4): publishable package metadata and pack smoke test`.

### Task C3: T5, T7 — postinstall patches and script wrappers

**Files:**
- Delete: `scripts/run-bob.mjs`, `run-tsup.mjs`, `run-tsx.mjs`, `run-vitest.mjs`
- Modify: every `package.json` script that uses them (direct `tsup`, `vitest`, `tsx`, `bob`); root `package.json` (`postinstall` removed; `"demo:setup": "node scripts/patch-hermes-podspec.mjs && node scripts/patch-simulator-open.mjs"`); `.npmrc` (drop the `tsup` and `tsx` hoist entries; keep `node-linker=hoisted` only if `pnpm demo:ios` fails without it, with the reason in a comment)

- [ ] **Step 1: Check.** Run `pnpm install && git status --porcelain node_modules` (with the patched files listed). Expected today: patched files differ.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `pnpm install && pnpm turbo run build test typecheck`, then `pnpm demo:setup && pnpm demo:ios` on a Mac. Expected: PASS, and plain install modifies nothing.
- [ ] **Step 4: Commit.** `chore(T5,T7): remove postinstall patches and script wrappers`.

### Task C4: T2 — CI jobs

**Files:**
- Modify: `.github/workflows/ci.yml`
- Create: `.nvmrc` (`24`); root `vitest.workspace.ts` coverage thresholds, or one per server package (`lines 90, functions 90, branches 85, statements 90`)

**Interfaces:** These jobs run on `pull_request` and `push` to `main`. Use the T2 table from `spec_1.0.md` verbatim:
- `node`: install `--frozen-lockfile`, lint, format check, build, typecheck, test with coverage, plus the existing core-imports and vector-count checks
- `redis`: `redis:7` service, `REDIS_URL` set, runs the A1 store contract, the A2 Redis suite and the A3 limiter contract
- `android`: JDK 17, `./gradlew :attest-native:test` and `:app:assembleDebug` in bank-host
- `ios`: `macos-latest`, `swift test --package-path packages/attest-native/ios/AttestKit`, then `pod install` and a simulator `xcodebuild` of bank-host
- `pack`: `node scripts/pack-smoke.mjs`
- `changeset`: `pnpm changeset status --since=origin/main`

- [ ] **Step 1: Push the branch and open a draft PR.** Expected: the new jobs run. Fix until all six pass. The coverage thresholds may fail; add tests rather than lowering them.
- [ ] **Step 2: Owner (O6).** Make the six checks required on `main`.
- [ ] **Step 3: Commit.** `ci(T2): node, redis, android, ios, pack and changeset jobs`.

### Task C5: D2, D3, D4 — ADRs, READMEs, integration guide, roadmap

**Files:**
- Modify: `docs/adr/0003`–`0012` (each gets Context, Decision, Consequences)
- Create: `docs/adr/0013-hard-reason-precedence.md` (K5), `0014-error-envelope.md` (K1), `0015-body-contract.md` (K7), `0016-unverified-routing.md` (K6), `0017-nonce-purpose-and-counter.md` (K9, K10, R1), `0018-esm-only.md` (K14), `0019-attestfetch-entry-point.md` (K16), `0020-dependency-errors.md` (R8)
- Create: `README.md` (root: what it does, install, a 20-line server quickstart, a 10-line client quickstart), `packages/*/README.md` (API, options, errors), `docs/integration.md`
- Modify: `ROADMAP.md` (the work sections become a link to `spec_1.0.md` and this file; the findings history stays)

**Interfaces:**
- The `attest-native` README covers:
  - the App Attest capability and the `appattest-environment` entitlement
  - the Play Integrity cloud project
  - the PATH and body contract (K7, K8)
  - every B6 error code, with what the app should do
- `docs/integration.md` covers:
  - middleware order and body parsers (`attestRawBodyVerify`)
  - compression (415)
  - proxies (`config.trustProxy`, R7)
  - multi-instance deployment with Redis, and the Cluster hash tag
  - the custom-decoder warning (A8)
  - a production checklist: real mode, no debug, Redis store, rate limits, `allowedValidationCategories`, `onError` and `onVerdict` wired

- [ ] **Step 1: Write the docs.** Every code sample is a file under `docs/snippets/` and is type-checked by a new `docs` turbo task: `tsc --noEmit -p docs/snippets`.
- [ ] **Step 2: Run** `pnpm turbo run typecheck`. Expected: PASS, including the snippets. Check every README's names against SPEC §7 with `grep`.
- [ ] **Step 3: Commit.** `docs(D2,D3,D4): ADRs, READMEs, integration guide, roadmap`.

### Task C6: E1 — examples

**Files:**
- Modify: `examples/bank-server/src/index.ts`
  - the default mode is `real`; mock needs `ATTEST_ALLOW_MOCK=1`
  - `RedisAttestStore` when `REDIS_URL` is set
  - Apple hooks and `createGoogleApiDecodeHooks`
  - no verdict in responses
- Modify: `examples/bank-host`
  - uses `attestFetch`
  - `.env` mock/real switch
  - iOS `.entitlements` with `appattest-environment` (development for Debug, production for Release) and a configurable bundle ID
  - Android cloud project number from config
  - a handler for each B6 code
  - the Jest mock returns SPEC headers
- Delete: `examples/bank-app`

- [ ] **Step 1: Run** `pnpm demo:server` in real mode with no Apple or Google config. Expected: it fails at startup (S10).
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `pnpm turbo run build test typecheck lint` and both bank-host builds. Expected: PASS.
- [ ] **Step 4: Commit.** `feat(E1): reference examples on attestFetch, Redis and real verifiers`.

### Task C7: T6 — release process and `1.0.0-rc.0`

**Files:**
- Modify: `.changeset/config.json` (`baseBranch: "main"`)
- Merge: every `.changeset/*.md` into one `major` changeset for each package. Keep the K-by-K text.
- Create: `.github/workflows/release.yml` (`changesets/action`, `permissions: id-token: write, contents: write, pull-requests: write`, npm trusted publishing)

- [ ] **Step 1: Owner (O7).** Set up trusted publishing for each package name on npm.
- [ ] **Step 2: Implement.** Then run `pnpm changeset pre enter rc` and commit.
- [ ] **Step 3: Merge to `main`.** Expected: the release workflow opens a "Version Packages (rc)" PR. Merging it publishes `1.0.0-rc.0` with provenance. The first version after `changeset pre enter rc` is `rc.0`.
- [ ] **Step 4: Verify** in a clean directory: `npm i <each package>@1.0.0-rc.0` and run the pack-smoke import/require check against the registry. Expected: PASS, and each package shows a provenance badge.
- [ ] **Step 5: Commit** (with Step 2). `chore(T6): release workflow and rc pre mode`.

### Task C8: GA — milestone 5 and `1.0.0`

- [ ] **Step 1: Milestone 5 (O8).**
  - With rc packages, bank-host and bank-server (real mode, Redis store), each device gets `allow`, `step-up` and `deny` from one policy.
  - Record the demo (SPEC milestone 5).
  - File every problem as an rc finding.
- [ ] **Step 2: Whole-repo review.** Run the review on the most capable model.
  - Score every row of `spec_1.0.md` §8 with evidence.
  - Fix each row below 90 and each Critical or Important finding test-first, then publish `rc.N+1`.
- [ ] **Step 3: Exit.** When every §8 row is 90 or more and no Critical or Important finding is open, run `pnpm changeset pre exit`. The Version Packages PR publishes `1.0.0`.
- [ ] **Step 4: Check §0.** Write one line of evidence for each of the 6 conditions in `spec_1.0.md` §0 in the release notes.

---

## Order and parallelism

| Wave | Tasks | Exit |
|---|---|---|
| 1 | A0, A1, A4, A5, A6, B1, C1 (independent) | Suite green; Part A verifiers complete |
| 2 | A2, A3, B2, B3, C2, C3 | Contract suite on Redis; TurboModule builds; pack smoke passes |
| 3 | B4, B5, C4 | Real devices pass (§0.1 partly); all six CI jobs pass |
| 4 | B6, C5, C6 | Fixtures in CI; docs and examples complete |
| 5 | C7, C8 | `1.0.0-rc.0`, then `1.0.0` |

Task-to-work-item map:

| Task | Work items |
|---|---|
| A0 | phase 2 minors, O5 |
| A1–A3 | M3 |
| A4 | A5 |
| A5 | A7 |
| A6 | A8, R8 |
| B1 | B5, B6, B8 (JS) |
| B2 | B8 (native) |
| B3 | B2, B4, B9 (iOS) |
| B4 | B1, B2, B7 (iOS) |
| B5 | B3, B4, B7, B9 (Android) |
| B6 | E5 |
| C1 | T3 |
| C2 | T4, K14, K15 |
| C3 | T5, T7 |
| C4 | T2, T1 (with O6) |
| C5 | D2, D3, D4 |
| C6 | E1 |
| C7 | T6 |
| C8 | GA, §0, §8 |
