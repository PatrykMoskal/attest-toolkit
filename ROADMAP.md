# Roadmap to version 1.0

Work required before the first stable public release of attest-toolkit.

- **Normative contract:** [SPEC.md](./SPEC.md)
- **Architecture / threat model:** [docs/architecture.md](./docs/architecture.md), [docs/threat-model.md](./docs/threat-model.md)
- **Review date:** 2026-12-08, against `main` at `9ccfbe2`

Do **not** publish **1.0.0** until every feature in the confidence table scores **90 or above**.

---

## Release confidence

Score = confidence (0–100) that the feature is correct and shippable as 1.0. **Acceptance: ≥ 90.**

| # | Feature | Package | Score | Pass | Main blockers (roadmap IDs) |
|---|---------|---------|------:|:----:|-----------------------------|
| 1 | Request hashing (TS) + 20+ shared vectors | attest-core | **95** | ✅ | — |
| 2 | Production guardrails (mock / dev env refuse to boot) | attest-core | **92** | ✅ | — |
| 3 | Memory store (atomic nonce + counter CAS) | attest-store-memory | **85** | ❌ | M3 |
| 4 | Verdict types, schemas, policy engine | attest-core | **78** | ❌ | P2, S6 |
| 5 | Mock mode end to end | middleware, native | **75** | ❌ | P1, P2, B6 |
| 6 | Unverified path | middleware, native | **75** | ❌ | C6 |
| 7 | Docs, ADRs, threat model | docs | **75** | ❌ | D7, F3, F4 |
| 8 | Challenge endpoint (`GET /attest/challenge`) | middleware | **70** | ❌ | D4 |
| 9 | Demo apps (bank-host / bank-server) | examples | **60** | ❌ | D6 |
| 10 | Redis store | attest-store-redis | **50** | ❌ | D1, D2, D3 |
| 11 | Protected-route middleware (raw body → verify → policy) | middleware | **45** | ❌ | P1, P2, S2, S3 |
| 12 | Hash parity: Swift + Kotlin vectors in CI | native, CI | **40** | ❌ | B5, C5, E2 |
| 13 | Packaging and npm publish readiness | all | **40** | ❌ | F1–F6 |
| 14 | Android verification (Play Integrity) | attest-google | **35** | ❌ | S4, A6, A7, A8 |
| 15 | iOS key registration (`POST /attest`, server) | middleware | **35** | ❌ | P1, S2, A5, D4 |
| 16 | Rate limiting | middleware | **30** | ❌ | D4, D5 |
| 17 | iOS assertion verification | attest-apple | **25** | ❌ | S1, S5, A5 |
| 18 | Build, test, CI pipeline | repo | **20** | ❌ | P1, P2, E1–E4 |
| 19 | iOS native client (App Attest) | attest-native | **20** | ❌ | B1–B4, B7 |
| 20 | Android native client (Play Integrity) | attest-native | **10** | ❌ | C1–C3, C7 |
| 21 | `KEY_UNKNOWN` automatic recovery | attest-native | **5** | ❌ | B4 |

**2 of 21 features pass.** The server core is a sound 0.x base. The real-device path is not functional on either platform, and `main` does not build.

---

## Review findings (evidence)

Each finding was checked against the code or reproduced. Paths are relative to the repo root.

### Critical

1. **`main` is red.** `pnpm build`, `pnpm typecheck` and `pnpm test` all fail.
   - `attest-native` build: `bob` is resolved from the package's own `node_modules`, which the hoisted install does not create.
   - `attest-middleware-express` build: DTS error at `packages/attest-middleware-express/src/verify.ts:178`. The Zod-inferred `raw` is optional, but `Verdict.raw` is required.
   - `attest-middleware-express` tests: `middleware.test.ts` uses `afterEach` without importing it. The whole suite (7 tests, including the H3–H5 fixes) does not load. This is a regression from the PR #5 merge. The earlier "done" status of tasks H3–H5 is not proven on `main`.
2. **Every real iOS assertion fails (double hash).** The server passes `clientHash = SHA-256(payload)` as `payload` to `node-app-attest` (`packages/attest-apple/src/verifier.ts:73-80`). The library hashes `payload` again (`node_modules/node-app-attest/src/verifyAssertion.js:74`). iOS passes `SHA-256(payload)` as `clientDataHash` (`ios/AttestModule.swift`). So the server checks `SHA-256(SHA-256(payload))` against `SHA-256(payload)`, and the result is always `SIGNATURE_INVALID`. The unit tests stub the hook, so they cannot catch this.
3. **Protected routes hang behind a global JSON parser.** `rawBodyCapture` waits for a stream `end` event that never fires once `express.json()` has read the body. Reproduced: the request timed out (`ECONNABORTED`).
4. **`POST /attest` needs a JSON parser that breaks protected routes.** The router does not parse its own body. Without an app-level `express.json()`, the result is always `400 invalid_body` (reproduced). With one, finding 3 applies. `examples/bank-server` has no parser.
5. **Android verification accepts tokens it should not.**
   - The package name is checked only when present (`pkg && pkg !== …`).
   - `requestDetails.requestPackageName`, `timestampMillis` and the cloud project are never checked.
   - No real decoder ships: `createPlayIntegrityDecodeHooks` only wraps a caller function, and `@googleapis/playintegrity` is unused.

### High

6. **Policy cannot tell a replay from a weak device.** `evaluatePolicy` maps every `trusted: false` to `onFail`. With the SPEC example `.onFail("step-up")`, `NONCE_REUSED`, `HASH_MISMATCH` and `SIGNATURE_INVALID` produce **step-up instead of deny**.
7. **A counter regression is reported as `SIGNATURE_INVALID`.** `node-app-attest` throws `invalid signCount` before our `COUNTER_REGRESSED` check runs. That breaks Definition of 1.0, item 5.
8. **The Apple environment is never stored.** Assertions always assume `production` (`verifier.ts:86`), so `ENVIRONMENT_MISMATCH` on assert is dead code.
9. **iOS signing is not serialized.** `signQueue.async` returns before the async challenge fetch and assertion complete. Concurrent `signRequest` calls interleave, and the counter CAS then fails.
10. **`KEY_UNKNOWN` recovery is broken by design.** `src/http.ts` probes `/attest/health-key-unknown`, which does not exist. If it did exist, the probe would spend the nonce and the real request would fail with `NONCE_REUSED`. The function is not exported.
11. **The rate limiter trusts a spoofable header.** It keys on `X-Forwarded-For` without a trusted-proxy setting, and its `Map` grows without bound. `POST /attest` has no rate limit.

### Medium

12. **Redis store gaps.**
    - A Redis restart or `SCRIPT FLUSH` makes every call throw `NOSCRIPT` permanently, because the SHA is cached and never reloaded.
    - `"expired"` is unreachable: expired keys no longer exist, so they return `"unknown"`.
    - No test touches a real Redis.
13. **The memory store never deletes nonces.** Memory grows with every challenge.
14. **No request body size limit in `rawBodyCapture`.** A large body is buffered in memory.
15. **CI is not a real gate.**
    - Node 20 is used, but `node-app-attest@2.2.0` requires Node ≥ 24.
    - The `ios-hash` job ends in `|| echo …` and `android-build` only runs `echo`, so both always pass.
16. **Thin verifier tests.** `attest-apple`, `attest-google` and `attest-store-redis` have 1–2 tests each, with no recorded fixtures.
17. **Android client.**
    - It sends `INTEGRITY_TOKEN_PLACEHOLDER`.
    - `isSupported` always returns `true`.
    - `fetchChallenge` sets no timeouts, ignores the HTTP status, and parses JSON with a regex.
18. **iOS client.**
    - The challenge HTTP status is ignored.
    - After a reinstall, the Keychain can keep a key ID that App Attest no longer knows, which gives `E_ASSERTION` with no recovery.
    - The mock path is not compiled out of release builds.
19. **Publish metadata.**
    - The changeset bumps `minor`, so the next release is 0.2.0, not 1.0.0.
    - No package has `license` or `repository` fields.
    - The podspec has a placeholder homepage and author email.
    - Names are unscoped. They are free on npm today, but nothing reserves them.

---

## Definition of version 1.0

A release candidate satisfies **all** of:

1. Root `pnpm install && pnpm build && pnpm typecheck && pnpm test` passes on a clean checkout and in CI.
2. Every row in the confidence table scores ≥ 90.
3. Public packages install from npm under the chosen scope.
4. Mock app: challenge → sign → protected route succeeds on a simulator.
5. Real iPhone: `POST /attest` registers the key, then `trusted: true` on a protected route.
6. Real Android phone: `trusted: true` on a protected route with a real Play Integrity token.
7. Replayed nonce → `NONCE_REUSED` and **deny**. Lowered counter → `COUNTER_REGRESSED`. Tampered body → `HASH_MISMATCH`.
8. A production server config with `mode: mock` fails to start.
9. SPEC §7 public types are frozen after 1.0.0.

---

## Remaining work

### P. Restore a green `main` (do first)

| ID | Work | Done when |
|----|------|-----------|
| P1 | Fix the middleware test suite | `afterEach` is imported. All 7 `middleware.test.ts` tests load and pass. |
| P2 | Fix the DTS build | `parseMockVerdict` returns a `Verdict` (set `raw: parsed.data.raw ?? null`, or make `raw` required in the schema). `pnpm --filter attest-middleware-express build` passes. |
| E2 | Native package runners | `attest-native` uses root-resolving scripts for `bob` and `vitest` (same pattern as `run-tsup.mjs`). The root `pnpm build` passes. |
| E1 | Clean-checkout gate | Fresh clone: `pnpm install`, `pnpm build`, `pnpm typecheck`, `pnpm test` all succeed. |

### S. Security and correctness

| ID | Work | Done when |
|----|------|-----------|
| S1 | Fix the iOS double hash | Server passes the canonical payload bytes (`concatClientHashPayload`) to `node-app-attest`, not `computeClientHash`. A test uses the real library with a recorded fixture (E5), not a stub. |
| S2 | Body handling owned by the middleware | The router parses JSON for `POST /attest` itself. `rawBodyCapture` fails fast when the stream was already read (`req.readableEnded` or `req.body` already set) and returns a clear error instead of hanging. A tested max body size returns 413. |
| S3 | Integration order documented and tested | Tests cover the global `express.json()` case and the no-parser case for both endpoints. |
| S4 | Android binding checks | Require `appIntegrity.packageName` **and** `requestDetails.requestPackageName` to equal the configured package. Missing fields fail. |
| S5 | Real `COUNTER_REGRESSED` | Read the assertion counter before calling the library, or map the library's `invalid signCount` error to `COUNTER_REGRESSED`. A test uses the real library. |
| S6 | Hard failures always deny | `NONCE_*`, `HASH_MISMATCH`, `SIGNATURE_INVALID`, `COUNTER_REGRESSED`, `KEY_UNKNOWN`, `TOKEN_EXPIRED` → deny, whatever `onFail` says. `onFail` applies only to integrity-level failures (device or app level). ADR-0007 updated. |
| A5 | Store the Apple environment | `saveKey` persists the environment (an `AttestStore` contract change, so do it before the SPEC §7 freeze). Assertions use the stored value. |
| A6 | Policy owns the device level (Android) | A valid, bound token → `trusted: true`. `DEVICE_INTEGRITY_LOW` is a reason that policy acts on. |
| A7 | Token freshness | `timestampMillis` outside the allowed window → `TOKEN_EXPIRED`. The cloud project is validated when present. |
| A8 | Ship a real Google decoder | A `createGoogleApiDecodeHooks({ credentials })` wrapper around `@googleapis/playintegrity` `decodeIntegrityToken`, or the docs state clearly that integrators supply it. |

### B. iOS client

| ID | Work | Done when |
|----|------|-----------|
| B1 | Register the key with the server | `attest()`: challenge → `generateKey` → `attestKey(clientDataHash: SHA256(nonce))` → `POST /attest` → `204`. |
| B2 | One key per install | `attest()` is idempotent. It reuses the Keychain key ID once registered. |
| B3 | Serialize signing | The signing queue is held until the assertion completes (serial async queue or actor). A concurrency test on a device or simulator harness. |
| B4 | `KEY_UNKNOWN` recovery | Inside `signRequest`/fetch wrapper: on a `KEY_UNKNOWN` response, delete the local key, re-attest once, retry once. Delete `src/http.ts`. |
| B5 | Swift hash vectors in CI | XCTest/SwiftPM runs every `test-vectors/hashing.json` entry. A CI job fails on a mismatch, with no `|| echo`. |
| B6 | Mock path out of release builds | Compile-time flag. A release build cannot send `X-Attest-Mock-Verdict`. |
| B7 | HTTP robustness | Non-2xx challenge → reject. Invalid key after reinstall → re-attest path (B4). |

### C. Android client

| ID | Work | Done when |
|----|------|-----------|
| C1 | Real integrity token | `StandardIntegrityManager` with `requestHash = base64(clientHash)`. |
| C2 | Remove the placeholder | Real mode never sends `INTEGRITY_TOKEN_PLACEHOLDER`. |
| C3 | Prepare the provider | `attest()` warms the provider. One retry on `INTEGRITY_TOKEN_PROVIDER_INVALID`. |
| C5 | Kotlin vectors in CI | The existing `AttestHashingTest` runs in a CI Gradle job that can fail. |
| C6 | Unsupported device | `isSupported` checks Play services. When it is false, requests send `unverified`. |
| C7 | HTTP robustness | Connect and read timeouts, status check, JSON parsing instead of a regex. |

### D. Server hardening and docs

| ID | Work | Done when |
|----|------|-----------|
| D1 | Redis integration tests | The 100-way nonce and CAS tests run against a Redis service container in CI. |
| D2 | Redis script reload | Use `ioredis` `defineCommand`, or reload on `NOSCRIPT` and retry once. Tested. |
| D3 | Expired vs unknown | Redis behavior made consistent with the memory store, or the difference documented in SPEC §7.6. |
| D4 | Rate limits | `POST /attest` limited. Client key from `req.ip` with Express `trust proxy`, not raw `X-Forwarded-For`. Bounded memory (evict expired windows). |
| D5 | Limit re-attest abuse | Per-device and per-account limit on automatic re-attest (ADR-0009). |
| D6 | Example server real mode | `bank-server` wires `createNodeAppAttestHooks` and the Google decoder when env vars are present. Otherwise mock. |
| D7 | Integration guide | Middleware order, body parsing, headers, nonce TTL, store choice, trusted proxy, policy examples. |
| M3 | Memory store eviction | Expired and used nonces are evicted. Document that the memory store is single-process and dev-only. |

### E. Tests and CI

| ID | Work | Done when |
|----|------|-----------|
| E3 | Node 24 | CI uses Node 24. `engines` in the root and server packages says `>=24`. README updated. |
| E4 | CI gates are real | Root `pnpm build`, `typecheck` and `test` (core ≥ 90% coverage threshold) on PRs. Native jobs can fail. Triggers match the default branch. |
| E5 | Recorded fixtures | Redacted iOS attestation and assertion, plus an Android token payload. Verifier tests run the real libraries against them. |
| E6 | Mock demo in CI | The Maestro `sit-mock.yaml` flow runs in CI, or a signed checklist exists per release. |
| E7 | Real-device checklist | Manual gate before the tag: trusted, replay, counter, hash mismatch on one iPhone and one Android. |

### F. Publish version 1.0.0

| ID | Work | Done when |
|----|------|-----------|
| F1 | npm scope and names | Scope chosen and reserved (for example `@attest-toolkit/*`). Imports, docs and examples renamed. |
| F2 | Package metadata | `license`, `repository`, `homepage`, `publishConfig.access` in every package. Podspec homepage and author are real. |
| F3 | Changesets for 1.0.0 | The release changeset produces 1.0.0 (a `major` bump or `pre exit`), not 0.2.0. |
| F4 | README scope | What 1.0 includes, explicit out-of-scope list, Node 24 prerequisite. |
| F5 | Doc links | README → this file, threat model, integration guide. |
| F6 | Contract freeze | SPEC §7 (including the A5 store change) frozen. Breaking changes need a major bump. |

---

## Out of scope for 1.0

From SPEC: Expo config plugin, Fastify/Hono middleware, Postgres store, edge runtime adapter, a policy DSL beyond allow / step-up / deny.

---

## Recommended order

1. **P1, P2, E2, E1** — green `main`. Nothing else can be verified until this is done.
2. **S1, S2, S3, S4, S5, S6** — security and correctness fixes on the server.
3. **E3, E4** — make CI a real gate, so the fixes stay fixed.
4. **A5, A6, A7, A8** — server semantics. A5 changes the store contract, so land it before any freeze.
5. **B1–B7, then C1–C7** — real-device clients, with the B5 and C5 vector jobs.
6. **E5, D1, D2, D3** — fixtures and Redis.
7. **D4, D5, M3, D6, D7** — hardening, demo real mode, integration guide.
8. **E6, E7** — mock flow in CI, manual real-device gate.
9. **F1–F6** — publish **1.0.0**.

Re-score the confidence table after each phase. Release only when every row is ≥ 90.

---

## Verification commands

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
cd packages/attest-native/android && ./gradlew test   # Kotlin vectors (C5)
```

## Tracking

Use the roadmap IDs (**P1**, **S1**, **B1**, …) in PR titles. Update the score in the confidence table when an item is merged and verified.
