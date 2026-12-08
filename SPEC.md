# SPEC: React Native Attestation Toolkit

> Planning spec for Cursor. Draft v0.1, 26 Nov 2026.
> Read this whole file before planning. Build in the milestone order in section 11. Each milestone has acceptance criteria; don't start the next one until they pass.

## 1. Summary

An open-source **trust layer** for React Native device attestation. It puts Apple **App Attest** (iOS) and Google **Play Integrity** (Android) behind:

- one client API (a New Architecture TurboModule written in Swift and Kotlin),
- one server-side verdict format,
- built-in replay protection (single-use nonces and atomic counters),
- declarative policy (allow, step-up or deny),
- drop-in server middleware,
- a demo "fake bank" app that shows a signed money transfer being accepted or rejected.

**Problem it solves:** every team that ships attestation hand-wires challenges, replay protection, request hashing, key-loss recovery and verdict rules on top of two incompatible platform formats. Existing libraries cover only one piece each (see section 3).

## 2. Goals and non-goals

**Goals (v1)**
- A bare React Native TurboModule for iOS and Android. It must not depend on Expo.
- A Node verifier with one `Verdict` shape for both platforms.
- An in-memory store and a Redis store, with atomic nonce consumption and counter compare-and-set.
- Express middleware.
- A demo banking app and backend.
- Docs: a README with the threat model, an ADR folder, and test vectors.

**Later (not v1)**
- Edge runtimes (an adapter over `@bradford-tech/supabase-integrity-attest`, which uses only WebCrypto).
- A Postgres store.
- Fastify and Hono middleware.
- An Expo config plugin.
- Extra policy rules.

**Non-goals**
- Writing our own crypto or CBOR verification. Wrap existing verifiers.
- Root or jailbreak heuristics. They run on the device, can be bypassed, and aren't attestation.
- Replacing `@expo/app-integrity` or `node-app-attest`.
- User authentication. Attestation proves the app and the device, not the user.

## 3. Prior art (build on these, don't duplicate them)

| Project | Covers | Gap we fill |
|---|---|---|
| `@expo/app-integrity` | Client, both platforms (Expo) | No server side; Expo dependency |
| `react-native-nitro-device-integrity` (v0.1.0) | Client, both platforms | Issues tokens but doesn't verify them |
| `node-app-attest` (v2.2.0, Node 24+) | Server, iOS | iOS only; no storage, policy or middleware |
| `appattest-checker-node` | Server, iOS | Not updated since Oct 2024 |
| `@bradford-tech/supabase-integrity-attest` (v0.9.1) | Server, iOS, edge (WebCrypto) | iOS only; pre-1.0 |
| `@googleapis/playintegrity` | Server, Android (decode via Google) | Decodes only; no verdict rules |
| Expo `with-app-integrity` example | Both, sample app | Hand-wired glue, not a package |

## 4. Architecture

Ports and adapters. `attest-core` defines the interfaces and owns the rules. Everything specific to a platform, runtime or database is an adapter.

```mermaid
flowchart LR
  subgraph Phone
    App[RN app] --> TM[attest-native<br/>Swift / Kotlin TurboModule]
  end
  TM -- "signed request" --> MW[attest-middleware-express]
  MW --> Core[attest-core<br/>verdict, policy, hashing spec]
  Core --> Apple[attest-apple<br/>wraps node-app-attest]
  Core --> Google[attest-google<br/>Play Integrity decode]
  Core --> Store[(attest-store-*<br/>memory, Redis)]
  Core --> Policy{allow / step-up / deny}
```

## 5. Repository layout

```
/
├─ SPEC.md
├─ docs/
│  ├─ adr/                 # one file per decision in section 9 (0001-ports-and-adapters.md, ...)
│  ├─ threat-model.md
│  └─ hashing-spec.md      # normative; copied from section 7.2 and kept in sync
├─ packages/
│  ├─ attest-native/       # RN TurboModule (create-react-native-library, builder-bob)
│  ├─ attest-core/         # any JS runtime, WebCrypto only, no node:* imports
│  ├─ attest-apple/        # Node 24+, wraps node-app-attest
│  ├─ attest-google/       # Node, wraps @googleapis/playintegrity
│  ├─ attest-store-memory/
│  ├─ attest-store-redis/  # ioredis + Lua scripts for atomic ops
│  └─ attest-middleware-express/
├─ examples/
│  ├─ bank-app/            # RN app, fake transfer screen + verdict debug panel
│  └─ bank-server/         # Express backend using all packages
├─ test-vectors/           # shared hashing vectors + recorded real attestation fixtures
└─ .github/workflows/
```

## 6. Tech stack

| Layer | Choice |
|---|---|
| Mobile API | React Native New Architecture, TurboModule via Codegen, TypeScript spec |
| iOS | Swift, `DCAppAttestService`, CryptoKit SHA-256, Keychain for the key ID. iOS 14+ |
| Android | Kotlin, Play Integrity **standard** API (`StandardIntegrityManager`), coroutines |
| Library tooling | create-react-native-library, react-native-builder-bob |
| Server | TypeScript strict, ESM, tsup builds, Node 24+ |
| Validation | zod for the verdict, policy and config schemas |
| Storage | In-memory, then Redis (Lua for atomic operations) |
| Monorepo | pnpm workspaces, Turborepo, Changesets |
| Testing | Vitest with recorded fixtures; Maestro on real devices |
| CI | GitHub Actions: lint, typecheck, unit tests, iOS and Android builds |

## 7. Contracts

### 7.1 Client API (`attest-native`)

```ts
type AttestationMode = "real" | "mock";

interface AttestClient {
  configure(opts: {
    baseUrl: string;
    mode: AttestationMode;            // "mock" must be compiled out of release builds
    androidCloudProjectNumber?: string;
  }): Promise<void>;

  isSupported(): Promise<boolean>;    // false -> requests carry an explicit "unverified" marker

  /** iOS: generateKey + attestKey + POST /attest. Android: warm up the token provider. Idempotent. */
  attest(): Promise<void>;

  /** Returns headers to attach to a protected request. Signing is serialized per device (see D5). */
  signRequest(req: {
    method: string;
    path: string;
    body: Uint8Array | string;        // the EXACT bytes that will be sent
  }): Promise<Record<string, string>>;
}
```

Behaviour:
- The key ID is stored in the Keychain on iOS. On Android there is no key; the token provider is cached.
- If the server answers `KEY_UNKNOWN`, the module deletes its local key, re-attests **once** and retries the request. The app never sees this.
- If the provider has expired on Android (`INTEGRITY_TOKEN_PROVIDER_INVALID`), the module re-prepares it once and retries.

### 7.2 Request hashing spec (normative, the single most important contract)

```
clientHash = SHA-256( UTF8(METHOD) || 0x0A || UTF8(PATH) || 0x0A || UTF8(NONCE) || 0x0A || RAW_BODY_BYTES )
```

- `METHOD` is uppercase. `PATH` includes the query string exactly as sent. `NONCE` is the server-issued single-use value.
- `RAW_BODY_BYTES` are the exact bytes on the wire. **Do not** canonicalize the JSON, because Swift, Kotlin and JS serialise numbers and Unicode differently. If canonical JSON is ever needed, use RFC 8785 (JCS).
- The server hashes the raw body **before** any body parser runs.
- iOS signs `clientHash` with `generateAssertion`.
- Android puts `base64(clientHash)` in the Play Integrity `requestHash`. The limit is 500 bytes, so always send the hash, never the body.
- `test-vectors/hashing.json` holds at least 20 vectors (empty body, binary body, Unicode path, query strings). The Swift, Kotlin and TS implementations must all pass every vector in CI.

### 7.3 Headers

| Header | Value |
|---|---|
| `X-Attest-Platform` | `ios` \| `android` \| `unverified` |
| `X-Attest-Nonce` | Server-issued nonce |
| `X-Attest-Key-Id` | iOS only |
| `X-Attest-Assertion` | iOS: base64 assertion |
| `X-Attest-Token` | Android: integrity token |
| `X-Attest-Mock-Verdict` | Only accepted when the server is in `mock` mode |

### 7.4 Server endpoints (provided by the middleware package)

- `GET /attest/challenge` returns `{ nonce, expiresAt }`. The nonce has a TTL of 5 minutes and is single use.
- `GET /attest/challenge` sends `Cache-Control: no-store`.
- `POST /attest` takes `{ keyId, attestation, nonce }` (iOS only) and returns `204`.
- Protected routes are `app.post("/transfer", ...attest(deps, { policy }), handler)`. The verdict is available at `req.attest`.

Every non-2xx body is `{ error, reasons }`. `verdict` appears only when `debug: true`, which production rejects.

| Condition | Status | `error` | `reasons` |
|---|---|---|---|
| Challenge rate limit exceeded | 429 | `rate_limited` | `[]` |
| Store or dependency failure | 503 | `attest_unavailable` | `[]` |
| `POST /attest` with no iOS verifier configured | 501 | `verifier_not_configured` | `[]` |
| Invalid JSON or invalid request body | 400 | `invalid_request` | `[]` |
| Body over the limit | 413 | `payload_too_large` | `[]` |
| `POST /attest` nonce or attestation rejected | 403 | `attest_denied` | the reason code |
| Policy result `deny` | 403 | `attest_denied` | `verdict.reasons` |
| Policy result `step-up` | 428 | `attest_step_up` | `verdict.reasons` |
| `reasons` contains `KEY_UNKNOWN` (any policy) | 401 | `attest_key_unknown` | `["KEY_UNKNOWN"]` |
| Request body consumed before `attest()` | 403 | `attest_denied` | `["HASH_MISMATCH"]` |

### 7.5 Verdict (public API, versioned, changes only in a major release)

```ts
type ReasonCode =
  | "NONCE_UNKNOWN" | "NONCE_REUSED" | "NONCE_EXPIRED"
  | "HASH_MISMATCH" | "SIGNATURE_INVALID" | "COUNTER_REGRESSED"
  | "KEY_UNKNOWN" | "APP_UNRECOGNIZED" | "DEVICE_INTEGRITY_LOW"
  | "TOKEN_EXPIRED" | "ENVIRONMENT_MISMATCH" | "UNSUPPORTED_DEVICE";

type Verdict = {
  trusted: boolean;                 // token valid and bound to this request; independent of policy
  platform: "ios" | "android";
  app: "genuine" | "unrecognized" | "unknown";
  device: "strong" | "standard" | "basic" | "none" | "unverified";
  risk: "low" | "medium" | "high";
  reasons: ReasonCode[];
  keyId?: string;
  raw: unknown;                     // untouched platform payload, for audits
};
```

### 7.6 Store interface

```ts
interface AttestStore {
  putNonce(nonce: string, ttlSec: number): Promise<void>;
  consumeNonce(nonce: string): Promise<"ok" | "unknown" | "reused" | "expired">; // atomic
  saveKey(keyId: string, publicKey: string, counter: number): Promise<void>;
  getKey(keyId: string): Promise<{ publicKey: string; counter: number } | null>;
  compareAndSetCounter(keyId: string, expectedMax: number, next: number): Promise<boolean>; // atomic, next > stored
}
```

### 7.7 Policy

```ts
const policy = require({ app: "genuine", device: ["strong", "standard"] })
  .onUnverified("deny")
  .onFail("step-up");

app.post("/transfer", ...attest(deps, { policy }), handler);
```

`policy` is a builder (`.build()` optional) or a plain `PolicyConfig`. An invalid policy throws when `attest()` is called.

Proof failures (the hard set: `NONCE_UNKNOWN`, `NONCE_REUSED`, `NONCE_EXPIRED`, `HASH_MISMATCH`, `SIGNATURE_INVALID`, `COUNTER_REGRESSED`, `KEY_UNKNOWN`, `TOKEN_EXPIRED`, `ENVIRONMENT_MISMATCH`) always deny, overriding both `onUnverified` and `onFail`; `onFail` covers only integrity-level failures.

## 8. Environments

| Env | Mode | Server config |
|---|---|---|
| dev | `mock` | Simulators allowed; verdict comes from `X-Attest-Mock-Verdict` |
| SIT | `mock` | Same, but the full flow runs, including the deny, step-up and `KEY_UNKNOWN` paths |
| UAT | `real` | `allowDevelopmentEnvironment: false`; Apple validation category **2 (TestFlight)**; Play internal testing builds |
| prod | `real` | Apple validation category **4 (App Store)** only; real Play verdicts |

Guardrails:
- `mock` is compiled out of release builds.
- The prod server **refuses to start** if `mode=mock` or `allowDevelopmentEnvironment=true`.
- UAT is the only true end-to-end check, because sideloaded debug builds don't get production verdicts.

## 9. Decisions (write each as an ADR in `docs/adr/`)

| ID | Decision | Drawback |
|---|---|---|
| D1 | Ports-and-adapters monorepo with a runtime-agnostic core | More packages and more release overhead |
| D2 | Wrap `node-app-attest` and Google's decode API; no crypto of our own | The v1 server needs Node 24+ and moves at upstream's release pace |
| D3 | Sign the raw body bytes plus method, path and nonce (section 7.2) | Proxies that re-encode bodies break it; the middleware must capture bytes before parsing |
| D4 | Server-issued single-use nonce with a TTL, consumed atomically | An extra round trip unless nonces are prefetched or returned with each response |
| D5 | Atomic compare-and-set on the App Attest counter | Concurrent requests from one device can arrive out of order, so the module serializes signing |
| D6 | One verdict shape for both platforms, keeping the raw payload | Hides platform nuance unless you read `raw` |
| D7 | Declarative policy: allow, step-up or deny | A small rules language to design and document |
| D8 | An explicit `unverified` verdict for simulators and unsupported devices | Fail-closed policies lock out devices without Play services |
| D9 | `KEY_UNKNOWN` triggers one automatic re-attest | Can be abused to force re-attestation, so it needs rate limits per device and per account |
| D10 | Attest once, then assert per request; warm up the Android provider at launch | More client state and a cost at Android launch |
| D11 | Bare RN first, Expo config plugin later | Expo users may just use the official module |
| D12 | `mock` mode for dev and SIT, `real` mode for UAT and prod, locked in server config | Two code paths to keep honest; mock must never ship |

## 10. Testing strategy

- **Unit tests:** Vitest in every package. Run the shared hashing vectors in TS, XCTest for Swift and JUnit for Kotlin.
- **Fixtures:** record real attestations, assertions and Play tokens from devices once and commit them, with secrets redacted. Unit tests verify against them, since neither service works on simulators.
- **Store tests:** a concurrency test fires 100 parallel `consumeNonce` and `compareAndSetCounter` calls, and exactly one must win.
- **E2E:** Maestro flows on a real iPhone and a real Android phone, run manually before each release. SIT runs the same flows in mock mode in CI.
- **Coverage gate:** at least 90% on `attest-core`.

## 11. Milestones and acceptance criteria

1. **Core (week 1).** `attest-core` types, hashing implementation, zod schemas, store interface and memory store.
   - Accept when all hashing vectors pass in TS, the memory store passes the concurrency test, and there are no `node:*` imports in core.
2. **iOS end to end (week 2).** Swift TurboModule, `attest-apple`, Express middleware, the challenge and attest endpoints.
   - Accept when the hashing vectors pass in Swift and a real iPhone registers and gets `trusted: true` on `/transfer`. A replayed request gets `NONCE_REUSED` and a lowered counter gets `COUNTER_REGRESSED`.
3. **Android (week 3).** Kotlin module and `attest-google` with verdict mapping.
   - Accept when the hashing vectors pass in Kotlin and a real Android phone gets `trusted: true`. A changed body gets `HASH_MISMATCH`.
4. **Hardening (week 4).** Key-loss recovery, rate limits, Redis store, the unverified path, mock mode and environment guardrails.
   - Accept when wiping the server's key store leads to an automatic re-attest and the request succeeds, the Redis store passes the concurrency test, and the prod config with mock mode fails to boot.
5. **Demo (week 5).** `examples/bank-app` and `bank-server`, the verdict debug panel, and the threat-model README.
   - Accept when a transfer can be shown being allowed, stepped up and denied on a device.
6. **Release (week 6).** ADRs D1 to D12, a docs site, a Changesets release to npm, and a blog post draft on how verification works.

## 12. Prerequisites (human, before milestone 2)

- An Apple Developer Program membership and an App ID with the App Attest capability.
- A Google Cloud project linked in the Play Console, Play Integrity enabled, and a service account for decoding.
- A real iPhone and a real Android phone.
- Node 24+ and pnpm.

## 13. Known limits

- Play Integrity has a default daily quota, so protect only sensitive endpoints.
- App Attest attestation is rate-limited, so attest once per install.
- Attestation proves the app and the device, not the user. Pair it with authentication and fraud signals.
