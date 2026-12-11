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
| 5 | Mock mode end to end | middleware, native | **75** | ❌ | P2, B6 |
| 6 | Unverified path | middleware, native | **75** | ❌ | K6, S11 |
| 7 | Docs, ADRs, threat model | docs | **75** | ❌ | D7, F3, F4 |
| 8 | Challenge endpoint (`GET /attest/challenge`) | middleware | **70** | ❌ | D4 |
| 9 | Demo apps (bank-host / bank-server) | examples | **60** | ❌ | D6 |
| 10 | Redis store | attest-store-redis | **50** | ❌ | M3, T2 |
| 11 | Protected-route middleware (raw body → verify → policy) | middleware | **45** | ❌ | S7, S8, S11, S12 |
| 12 | Hash parity: Swift + Kotlin vectors in CI | native, CI | **40** | ❌ | B5, C5, E2 |
| 13 | Packaging and npm publish readiness | all | **40** | ❌ | T4, T6 |
| 14 | Android verification (Play Integrity) | attest-google | **35** | ❌ | A6, A7, A8, E5 |
| 15 | iOS key registration (`POST /attest`, server) | middleware | **35** | ❌ | A5, K11, E5 |
| 16 | Rate limiting | middleware | **30** | ❌ | M3 |
| 17 | iOS assertion verification | attest-apple | **25** | ❌ | A5, S10, E5 |
| 18 | Build, test, CI pipeline | repo | **20** | ❌ | T1, T2, T3 |
| 19 | iOS native client (App Attest) | attest-native | **20** | ❌ | B1, B2, B4, B6 |
| 20 | Android native client (Play Integrity) | attest-native | **10** | ❌ | B3, B4, B6 |
| 21 | `KEY_UNKNOWN` automatic recovery | attest-native | **5** | ❌ | K1, B5 |

Blocker IDs not in spec_1.0.md are legacy IDs from the 2026-12-08 review; spec_1.0.md task IDs are authoritative.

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

The work plan, the order of work and the verification commands now live in [spec_1.0.md](./spec_1.0.md) and [spec_1.0.vol2.md](./spec_1.0.vol2.md). Use the task IDs from those files in PR titles.

---

## Out of scope for 1.0

From SPEC: Expo config plugin, Fastify/Hono middleware, Postgres store, edge runtime adapter, a policy DSL beyond allow / step-up / deny.

---

## Tracking

Use the spec IDs (**S7**, **M3**, **B1**, …) from spec_1.0.md in PR titles. Update the score in the confidence table when an item is merged and verified.
