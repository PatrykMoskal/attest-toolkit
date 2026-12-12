# GA readiness review: findings (2026-12-11, main 7c3f90f)

These are the findings of the whole-repo review for spec_1.0.vol2 Task C8 step 2. The review found no Critical findings. The plan for the fixes is in `2026-12-11-1.0-ga-fixes.md`.

## Scores

**At or above 90 today:**
- Hashing
- Challenge/nonce
- Memory store
- Middleware
- Unverified clients
- Observability
- CI

**Can reach 90 without devices:**
- Redis
- Policy
- Rate limiting
- Packaging
- Docs
- JS bindings
- Mock/guardrails

**Need device runs (score without a device in parentheses):**
- iOS registration (~88)
- iOS assertion (~88)
- Android verify (~86)
- KEY_UNKNOWN (~88)
- iOS client (~85)
- iOS signing (~85)
- Android client (~82)
- Examples (~85)

## Important

### I1. iOS dev keys map to `app: "unknown"`

- **Where:** `attest-apple/src/verifier.ts:215`.
- **Failure:** a dev-signed iPhone never gets `allow` under `require({app:"genuine"})`. Every request returns 428 step-up. TestFlight builds (category 2) are rejected by bank-server, which allows only `[3,4]` in dev and `[4]` in prod. SPEC §7.5 documents only the Android mapping.

### I2. The demo has no deny or deterministic step-up control

- **Where:** `examples/bank-host/App.tsx:74-75`.
- **Failure:** milestone 5 needs allow, step-up and deny on each device. An honest client never produces a hard reason, so deny is unreachable.

### I3. O5 was never decided

- **Where:**
  - `attest-google/src/verifier.ts:156-165,196-198`: a package mismatch is soft, with only `APP_UNRECOGNIZED`.
  - `attest-core/src/policy.ts:121-123`: `!trusted` returns `onFail`.
- **Failure:** `onFail("allow")` admits an untrusted verdict, which contradicts K4.

### I4. The `{attest}` hash tag puts every key in one Cluster slot

- **Where:** `attest-store-redis/src/redis-store.ts:58-64`, `rate-limit.ts:44`.
- **Failure:** every script and MULTI touches one key, so the tag is not needed for atomicity. On Cluster, all keys live on a single shard. The docs give the wrong reason for the tag.

### I5. Exports are wider than SPEC §7

**Not in SPEC:**

| Package | Symbols |
|---|---|
| middleware | `wrapAsync`, `applyPolicy`, `verifyAttestedRequest`, `rejectionFor`, `sendAttestError`, `createAttestErrorHandler` |
| store-redis | the `*_SCRIPT` constants |
| core | `iosAttestBodySchema`, `challengeResponseSchema`, `generateNonce`, `challengeExpiresAt`, `ATTEST_HEADERS`, … |

**Failure:** `verifyAttestedRequest(deps)` takes an `AttestSetup` type that is not exported. A caller who builds that setup by hand skips `resolveAttestSetup`, and with it the K13 guardrail. A hand-built `mode:"mock"` setup is accepted.

### I6. `attestFetch` uses one FIFO queue with no timeout

- **Where:** `attest-native/src/attestFetch.ts:45-48`, `queue.ts`.
- **Failure:** one hung request blocks every later `attestFetch` in the app. RN Android OkHttp has no default timeout.

### I7. The docs are wrong about current behaviour

| File | What is wrong |
|---|---|
| `ROADMAP.md:14-41` | Says "2 of 21 pass" and lists Critical findings that are already fixed. |
| `docs/architecture.md:307-313` | Says there is a placeholder token, describes `http.ts` recovery, and says iOS stops after `generateKey`. |
| `docs/future-roadmap.md:28-41` | Out of date. |
| `packages/*/CHANGELOG.md` | Says "`requirements.trusted` … has no effect". It actually throws, because the schema is `.strict()`. |

### I8. No ADR for K12 or K15

K11 appears only in passing in ADR 0009. As written, §0.6 fails.

### I9. The Play Integrity decode quota can be drained

- **Where:** `middleware-express/src/verify.ts:166-179`. Protected routes have no per-IP limit.
- **Failure:** an attacker fetches a nonce, sends a garbage token, and costs one Google decode call each time. One IP can spend the default quota of 10k decodes per day. After that, Google returns 429 and every Android user gets 503.

## Minor

| ID | Location | Finding |
|---|---|---|
| M1 | `config.google` | `cloudProjectNumber` is required but unused. A second `packageName` in `createGoogleApiDecodeHooks` can silently differ from `config.google.packageName`. |
| M2 | repo secrets | `NPM_TOKEN` is still a secret. Owner action: RELEASING step 6. |
| M3 | npm dist-tags | `latest` points at the rc. This is expected; `pre exit` fixes it. |
| M4 | CI | The native tarball is never installed into a fresh RN app. |
| M5 | `examples/maestro/sit-mock.yaml` | Stale: `appId com.example.bank`, and it checks a missing panel. |
| M6 | `middleware.ts:33` | `reportedUnconfigured` is module-level, so only the first router in a process is told. |
| M7 | server packages | `./package.json` is not exported. |
| M8 | `KeyStore.swift:52` | Hypothesis: a reboot before first unlock wrongly deletes the key. |
| M9 | `AttestModule.kt:33` | The coroutine scope is never cancelled (no `invalidate()`). |
| M10 | `MemoryAttestStore` | Options are not validated. |
| M11 | `docs/integration.md` | Does not say that a proxy which rewrites the path breaks PATH and gives `HASH_MISMATCH`. |
| M12 | `attestFetch.ts:48-62` | A request aborted while queued still signs and spends a nonce. |
| M13 | native mock | Always sends `allow`. |
| M14 | `ci.yml` | Actions are tag-pinned. |
| M15 | `redis-store.ts:117` | Hypothesis: `getKey` treats a missing environment as `production`. |
| M16 | rate limiting | With `trustProxy:false` behind a load balancer or CGNAT, all clients share one bucket and nothing signals it. |
