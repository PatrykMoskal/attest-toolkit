# Architecture: attest-toolkit

> Last checked against the code: 2026-12-24. [SPEC.md](../SPEC.md) is normative; this file is a map.

## Executive summary

**attest-toolkit** is an open-source trust layer for React Native apps. It binds HTTP requests to **Apple App Attest** (iOS) and **Google Play Integrity** (Android) through a shared client API, a unified server **Verdict**, atomic **nonce** replay protection, and **declarative policy** (allow / step-up / deny). The repo is a **pnpm + Turborepo** monorepo using **ports and adapters**: runtime-agnostic rules live in `@attest-toolkit/core`; platform verification, storage, and Express glue are separate packages. A **fake bank** demo (`examples/bank-host` + `bank-server`) exercises the flow in **mock** mode without real device attestation.

## Tech stack

| Layer | Choices | Notes |
|-------|---------|-------|
| Runtime / language | TypeScript (Node 24 or later), Swift, Kotlin | Core must avoid Node-only imports in `@attest-toolkit/core` (CI enforces) |
| Client | React Native 0.76 or later, bare RN (no Expo config plugin in v1) | `packages/attest-native` |
| Server | Express 4.21+ or 5 | `@attest-toolkit/middleware-express` |
| Data / storage | In-memory store; Redis (Lua scripts) | `@attest-toolkit/store-memory`, `@attest-toolkit/store-redis` |
| External | Apple App Attest (`node-app-attest`), Play Integrity API | Wrapped in `@attest-toolkit/apple` / `@attest-toolkit/google` |
| Tooling | pnpm 9, Turborepo, Changesets, tsup, Vitest, react-native-builder-bob | Root `package.json`, `turbo.json` |

## Repository layout

```
attest-toolkit/
├── SPEC.md                    # Normative product spec and milestones
├── README.md
├── package.json               # Workspace scripts (build, test, demo:*)
├── pnpm-workspace.yaml        # packages/*, examples/*
├── turbo.json
├── docs/
│   ├── adr/                   # Architecture decision records (D1–D12)
│   ├── threat-model.md
│   ├── hashing-spec.md        # Normative request hash (sync with SPEC §7.2)
│   └── architecture.md        # This file
├── packages/
│   ├── attest-native/         # RN native module + JS facade
│   ├── attest-core/           # Types, hashing, policy, challenge, config
│   ├── attest-apple/          # iOS verify adapters (hook-based)
│   ├── attest-google/         # Android token decode → Verdict
│   ├── attest-store-memory/
│   ├── attest-store-redis/
│   └── attest-middleware-express/
├── examples/
│   ├── bank-server/           # Demo Express API (:3001)
│   └── bank-host/             # RN host app (demo)
├── test-vectors/
│   └── hashing.json           # Shared cross-language hash vectors
├── scripts/                   # tsup runner, demo helpers, RN pod patches
└── .github/workflows/         # ci.yml, release.yml
```

### Directory responsibilities

| Path | Responsibility |
|------|----------------|
| `packages/attest-core` | `Verdict`, `AttestStore` interface, request hashing, nonce helpers, policy DSL, prod guardrails, Zod schemas |
| `packages/attest-native` | `AttestClient` JS API over a codegen TurboModule; iOS logic in the Swift package `ios/AttestKit`; Android logic in Kotlin; hashing mirrored in native code |
| `packages/attest-apple` | Attestation/assertion verification orchestration using injectable `AppleVerifyHooks` |
| `packages/attest-google` | Play Integrity payload mapping and request-hash binding checks |
| `packages/attest-store-*` | Nonce consumption and App Attest counter CAS |
| `packages/attest-middleware-express` | `GET /attest/challenge`, `POST /attest`, `attest()` middleware |
| `examples/bank-server` | Minimal integrator: memory or Redis store, mock or real mode, `/transfer` protected route |
| `examples/bank-host` | Metro RN app calling `AttestClient` against `bank-server` |
| `docs/adr` | Recorded tradeoffs (ports/adapters, raw-body hash, KEY_UNKNOWN, mock vs real, etc.) |

## System context

```mermaid
flowchart LR
  User["Mobile user"]
  RN["bank-host / consumer app<br/>@attest-toolkit/native"]
  API["Integrator API<br/>@attest-toolkit/middleware-express"]
  Store[("AttestStore<br/>memory or Redis")]
  Apple["Apple App Attest"]
  Google["Google Play Integrity"]
  User --> RN
  RN -->|"GET /attest/challenge"| API
  RN -->|"protected request + X-Attest-* headers"| API
  API --> Store
  API --> Apple
  API --> Google
```

## Application layers

Vertical slice follows **ports and adapters** (`docs/adr/0001-ports-and-adapters.md`):

1. **Client (device)** — `AttestClient` fetches a server nonce, hashes the outgoing request per `docs/hashing-spec.md`, attaches platform attestation material as headers.
2. **Delivery (HTTP)** — Express router issues challenges and registers iOS keys; middleware captures **raw body bytes** before JSON parsing, then verifies and applies policy.
3. **Domain** — `@attest-toolkit/core`: hashing, `Verdict`, `ReasonCode`, policy evaluation, server config, challenge generation.
4. **Infrastructure** — `@attest-toolkit/apple` / `@attest-toolkit/google` verifiers (`createNodeAppAttestHooks`, `createGoogleApiDecodeHooks`, or your own hooks), `attest-store-*` persistence.

The native module is a codegen TurboModule: `NativeAttest.ts` holds the spec, `ios/AttestModule.mm` and `AttestModule.kt` implement the generated `NativeAttestSpec`.

## Module map

| Module / package | Purpose | Key entry files |
|------------------|---------|-----------------|
| `@attest-toolkit/core` | Shared contracts and rules | `packages/attest-core/src/index.ts`, `hashing.ts`, `policy.ts`, `types.ts` |
| `@attest-toolkit/native` | Device attestation client | `packages/attest-native/src/index.tsx`, `NativeAttest.ts`, `ios/AttestModule.mm`, `ios/AttestKit/Sources/AttestKit/Attestor.swift`, `android/.../AttestModule.kt`, `RequestSigner.kt` |
| `@attest-toolkit/apple` | iOS verify pipeline | `packages/attest-apple/src/verifier.ts` |
| `@attest-toolkit/google` | Android verify pipeline | `packages/attest-google/src/verifier.ts` |
| `@attest-toolkit/store-memory` | Dev / single-node store | `packages/attest-store-memory/src/memory-store.ts` |
| `@attest-toolkit/store-redis` | Production-oriented store | `packages/attest-store-redis/src/redis-store.ts`, `lua.ts` |
| `@attest-toolkit/middleware-express` | HTTP surface + middleware | `packages/attest-middleware-express/src/middleware.ts`, `verify.ts` |
| `bank-server` | Reference integration | `examples/bank-server/src/app.ts` |
| `bank-host` | Reference RN app | `examples/bank-host/App.tsx` |

## Runtime entry points

| Entry | Path | Role |
|-------|------|------|
| Workspace build/test | `package.json` → `turbo run build` / `test` | Builds all `dist/` and `lib/` artifacts |
| Demo API | `pnpm run demo:server` → `examples/bank-server/src/index.ts` | Listens on `PORT` (default 3001) |
| Demo Metro | `pnpm --filter bank-host start` | Bundles RN app with linked `@attest-toolkit/native` |
| Library (core) | `packages/attest-core/src/index.ts` | Published surface via `dist/index.js` |
| Library (middleware) | `packages/attest-middleware-express/src/index.ts` | `createAttestRouter`, `attest`, `attestMiddleware` |
| RN public API | `packages/attest-native/src/index.tsx` | Default export `AttestClient` |

## Key user flows

### Flow: Protected transfer (demo / mock)

**Trigger:** User taps transfer in `bank-host` after `configure` + `attest`.  
**Outcome:** Server returns transfer result with `verdict` and `policyAction` (allow, step-up, or 403 deny).

```mermaid
sequenceDiagram
  participant App as bank-host App.tsx
  participant NC as @attest-toolkit/native
  participant Srv as bank-server
  participant Core as @attest-toolkit/core policy
  App->>NC: attestFetch(POST /transfer, body)
  NC->>Srv: GET /attest/challenge
  Srv-->>NC: nonce
  NC->>Srv: POST /transfer + X-Attest-* headers + same body bytes
  Srv->>Srv: consumeNonce, verify proof
  Srv->>Core: evaluatePolicy
  Srv-->>NC: 200 + verdict, 401, 403 or 428
  NC-->>App: Response
```

**Implementation map**

| Step | Location |
|------|----------|
| Configure client (`mode: mock`) | `examples/bank-host/App.tsx` |
| Issue nonce | `packages/attest-middleware-express/src/middleware.ts` (`createAttestRouter`) |
| Client headers (mock) | `packages/attest-native/ios/AttestModule.swift` / `AttestModule.kt`; `src/mockVerdict.ts` when `mockVerdict` is set |
| Raw body capture | `packages/attest-middleware-express/src/body.ts` `rawBodyCapture` |
| Verify + mock header parse | `packages/attest-middleware-express/src/verify.ts` |
| Policy | `examples/bank-server/src/app.ts` (`require(...).build()`) |
| Handler | `examples/bank-server/src/app.ts` `/transfer` |

### Flow: iOS key registration (real mode, server side)

**Trigger:** Client `POST /attest` with `{ keyId, attestation, nonce }` after device key creation.  
**Outcome:** `204` and public key stored; later assertions require known `keyId`.

```mermaid
sequenceDiagram
  participant Client as iOS app
  participant Srv as createAttestRouter
  participant Store as AttestStore
  participant Apple as @attest-toolkit/apple hooks
  Client->>Srv: POST /attest
  Srv->>Store: consumeNonce
  Srv->>Apple: verifyIosAttestation
  Apple-->>Srv: publicKey
  Srv->>Store: saveKey(keyId, record) (409 if it exists)
  Srv-->>Client: 204
```

**Implementation map**

| Step | Location |
|------|----------|
| Route | `packages/attest-middleware-express/src/middleware.ts` `POST /attest` |
| Verification | `packages/attest-apple/src/verifier.ts` `verifyIosAttestation` |
| Persist key | `packages/attest-store-memory/src/memory-store.ts` (or Redis equivalent) |

**Note:** The iOS client registers the key through `POST {base}/attest`: `AttestModule.swift` `postAttest` expects 204 and throws otherwise. `Attestor.swift` `attest()` saves the key only after that call succeeds. No device run is recorded yet (see Open questions).

### Flow: iOS signed request (real mode)

**Trigger:** `signRequest` with platform `ios`, registered key.  
**Outcome:** Headers include assertion bound to `clientHash` per `docs/hashing-spec.md`.

| Step | Location |
|------|----------|
| Hash payload | `packages/attest-native/ios/AttestKit/Sources/AttestKit/AttestHashing.swift` |
| Assertion | `Attestor.swift` `sign`, `generateAssertion` |
| Server hash check + counter CAS | `packages/attest-apple/src/verifier.ts`, `verify.ts` |

### Flow: Android signed request (real mode)

**Trigger:** `signRequest` on Android.  
**Outcome:** On a supported device, headers include a Standard Integrity token that is bound to the request hash. Without Play services, headers carry the `unverified` platform and a nonce, with no token.

| Step | Location |
|------|----------|
| Hash payload and build headers | `RequestSigner.kt`, `AttestHashing.kt` |
| Prepare the provider, request the token | `IntegrityTokens.kt` |
| Decode the token | `packages/attest-google/src/google-api.ts` |
| Hash check and verdict | `packages/attest-google/src/verifier.ts` `verifyAndroidToken` |

## Data and state

- **Sources of truth:** Server `AttestStore` holds single-use nonces (TTL) and iOS App Attest keys (`publicKey`, monotonic `counter`). Defined in `packages/attest-core/src/types.ts`.
- **Client state:** iOS key id in the Keychain (`KeyStore.swift`); Android token provider in memory (`IntegrityTokens.kt`). No shared client DB.
- **Schema / models:** `Verdict`, `ReasonCode`, `PolicyConfig` in `packages/attest-core/src/types.ts` and `policy.ts`; `iosAttestBodySchema` in `packages/attest-core/src/schemas.ts`.
- **Migrations / seeds:** *(not applicable)* — ephemeral nonce/key state only.

## Authentication and authorization

This toolkit is **not** end-user authentication. It attests **app + device** integrity for HTTP requests.

- **Attestation gate:** `attest()` middleware in `packages/attest-middleware-express/src/middleware.ts` verifies headers and sets `req.attest`.
- **Authorization / policy:** `evaluatePolicy` in `packages/attest-core/src/policy.ts` maps `Verdict` → `allow` | `step-up` | `deny`. Deny → HTTP 403; step-up → 428.
- **Prod guardrails:** `assertProdGuardrails` in `packages/attest-core/src/config.ts` prevents mock/dev settings when `NODE_ENV=production` (used in `bank-server` and router creation).

## APIs and integrations

| Integration | Direction | Config / module |
|-------------|-----------|-----------------|
| Apple App Attest | Client signs; server verifies via hooks | `AttestServerConfig.apple` in `types.ts`; `@attest-toolkit/apple` |
| Play Integrity | Client token; server decodes via hooks | `google.packageName`, `cloudProjectNumber`; `@attest-toolkit/google` |
| Express routes | Inbound HTTP | `createAttestRouter`, `attest(deps, { policy })` |
| Redis | Optional store backend | `RedisAttestStore` + env-specific Redis connection *(caller-provided `ioredis`)* |

**Server endpoints** (middleware package, `SPEC.md` §7.4):

| Method | Path | Handler |
|--------|------|---------|
| GET | `/attest/challenge` | `createAttestRouter` |
| POST | `/attest` | iOS registration (requires `appleHooks`) |
| * | Protected routes | `attest()` stack: `rawBodyCapture` + `attestMiddleware` |

**Attest HTTP headers** (`ATTEST_HEADERS` in `packages/attest-core/src/types.ts`): `X-Attest-Platform`, `X-Attest-Nonce`, `X-Attest-Key-Id`, `X-Attest-Assertion`, `X-Attest-Token`, `X-Attest-Mock-Verdict`.

## Background processing and events

*(not applicable)* — synchronous request/response; no job queues or webhooks in-repo.

## Configuration and environments

| Variable (names only) | Used by | Purpose |
|------------------------|---------|---------|
| `NODE_ENV` | `bank-server`, guardrails | `production` blocks mock server config |
| `PORT` | `bank-server` | Listen port (default 3001) |
| `ATTEST_MODE` | `bank-server` | `mock` \| `real` |
| `APPLE_APP_ID` | `bank-server` | Apple app id list entry |
| `APPLE_VALIDATION_CATEGORIES` | `bank-server` | Comma-separated allowed validation categories, for example `2,4` (default `4`, or `3,4` in development) |
| `ANDROID_PACKAGE` | `bank-server` | Play package name |
| `GCP_PROJECT_NUMBER` | `bank-server` | Google Cloud project for Integrity |
| `GOOGLE_APPLICATION_CREDENTIALS_JSON` | `bank-server` | Service account that decodes tokens |
| `REDIS_URL` | `bank-server` (optional) | Use the Redis store and rate limiter |
| `TRUST_PROXY` | `bank-server` (optional) | `config.trustProxy` |
| `BANK_API_URL` | `bank-host` (optional) | Override API base URL |
| `ATTEST_REPO_ROOT` | Android hashing tests | Path to `test-vectors/hashing.json` |

**Environment matrix** (from `README.md` / `SPEC.md` §8):

| Env | Client `mode` | Server |
|-----|---------------|--------|
| dev / SIT | `mock` | `mode: mock`, accepts `X-Attest-Mock-Verdict` |
| UAT / prod | `real` | `mode: real`, guardrails enforced |

## Build, test, and deploy

| Concern | Command / location |
|---------|-------------------|
| Install | `pnpm install` (root) |
| Build all packages | `pnpm build` → Turborepo `build` |
| Test | `pnpm test` → Vitest per package; Android JUnit hashing vectors |
| Typecheck | `pnpm typecheck` |
| CI | `.github/workflows/ci.yml` — jobs `node`, `redis` (7 and 4), `android`, `ios`, `fresh-app` (0.76.3 and 0.89.1), `fresh-app-ios`, `maestro-android`, `changeset` |
| Demo server | `pnpm run demo:server` |
| Demo setup (once after install) | `pnpm run demo:setup` |
| Demo iOS/Android | `pnpm run demo:ios` / `demo:android` |
| Publish | `pnpm release` (Changesets) |
| Deploy | *(not found in repo)* — consumers embed packages in their apps/APIs |

**Package build styles:**

- Node libraries: `tsup` → `dist/` (`@attest-toolkit/core`, middleware, stores, apple, google).
- RN library: `react-native-builder-bob` → `packages/attest-native/lib/`.

## Cross-cutting concerns

- **Request hashing:** Single normative algorithm in `docs/hashing-spec.md`; implementations in `packages/attest-core/src/hashing.ts`, Swift/Kotlin under `@attest-toolkit/native`, vectors in `test-vectors/hashing.json`. CI requires ≥20 vectors.
- **Replay protection:** Atomic `consumeNonce` (a synchronous in-process check in the memory store, or Redis Lua in `packages/attest-store-redis/src/lua.ts`).
- **Counter regression:** the verifier compares the assertion counter with the stored one (`COUNTER_REGRESSED` if lower), then `advanceCounter` stores `max(stored, next)` (`verify.ts`, SPEC §7.6).
- **Rate limiting:** Fixed-window limits per client IP on `GET /attest/challenge` and `POST /attest`, and per `keyId` on `POST /attest` (`config.rateLimits`). The default limiter is `InMemoryRateLimiter` (`packages/attest-middleware-express/src/rate-limit.ts`); `RedisRateLimiter` (`packages/attest-store-redis/src/rate-limit.ts`) is for multi-process deployments. The client IP follows `config.trustProxy` (SPEC §7.4). A limiter error gives 503.
- **Error handling:** Verification failures become untrusted `Verdict` with `ReasonCode`; policy decides HTTP status. Router returns 403 `{ error: "attest_denied", reasons }` on failed iOS registration (K1).
- **Security notes:** Threat model in `docs/threat-model.md`. Middleware must read raw body before parsers (`docs/adr/0003-raw-body-hash.md`). No secrets committed; integrators supply Apple/Google credentials via their own hook implementations.

## Conventions for contributors

- New **domain rules** → `@attest-toolkit/core` only; keep WebCrypto-portable (no `node:` imports in `packages/attest-core/src`).
- New **platform verify** logic → extend `@attest-toolkit/apple` or `@attest-toolkit/google`, wire hooks from the integrator app.
- New **HTTP behavior** → `@attest-toolkit/middleware-express`; keep `Verdict` shape stable (`docs/adr/0006-unified-verdict.md`).
- **Client changes** → mirror hashing in both `AttestHashing.swift` and `AttestHashing.kt`; update shared vectors.
- **Decisions** → add ADR under `docs/adr/` and cross-reference `SPEC.md` §9.
- **Demo changes** → `examples/bank-host`.

## Related documentation

- [README.md](../README.md) — quickstart and package table
- [SPEC.md](../SPEC.md) — full contract and milestones
- [docs/threat-model.md](./threat-model.md)
- [docs/hashing-spec.md](./hashing-spec.md)
- [docs/adr/](./adr/) — D1–D12
- [examples/bank-host/README.md](../examples/bank-host/README.md)

## Open questions

- **Device verification:** The real-device paths (iOS registration and assertion, the Android Play Integrity token, `KEY_UNKNOWN` recovery end to end) have unit coverage with synthetic hooks; recorded device fixtures (B6) are pending. See [ROADMAP.md](../ROADMAP.md).
- **Swift hashing CI:** The `ios` CI job runs `swift test` on `packages/attest-native/ios/AttestKit`, but the shared hashing vectors have not been run on a physical device.
