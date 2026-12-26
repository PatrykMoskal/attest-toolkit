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

Ports and adapters. `@attest-toolkit/core` defines the interfaces and owns the rules. Everything specific to a platform, runtime or database is an adapter.

```mermaid
flowchart LR
  subgraph Phone
    App[RN app] --> TM[@attest-toolkit/native<br/>Swift / Kotlin TurboModule]
  end
  TM -- "signed request" --> MW[@attest-toolkit/middleware-express]
  MW --> Core[@attest-toolkit/core<br/>verdict, policy, hashing spec]
  Core --> Apple[@attest-toolkit/apple<br/>wraps node-app-attest]
  Core --> Google[@attest-toolkit/google<br/>Play Integrity decode]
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
│  ├─ bank-host/           # RN app, fake transfer screen + response debug panel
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
| CI | GitHub Actions jobs: `node` (lint, typecheck, unit tests, hashing vectors), `redis` (store integration), `android`, `ios`, `pack` (package contents), `changeset` |

## 7. Contracts

This section is frozen for 1.0. It records the decisions K1–K16 from `spec_1.0.md` §2. A change needs a major release.

### 7.1 Client API (`@attest-toolkit/native`) — K16

**Target 1.0 API, implemented in phase 3 (B5).**

```ts
type AttestationMode = "real" | "mock";
type AttestMockVerdict = "trusted" | "unrecognized-app" | "untrusted" | "key-unknown";

interface AttestClient {
  configure(opts: {
    baseUrl: string;
    mode: AttestationMode;            // "mock" exists only in debug builds (K13)
    androidCloudProjectNumber?: string;
    requestTimeoutMs?: number;        // attestFetch timeout per network attempt; default 30000, 0 disables; JS only (R4)
    mockVerdict?: AttestMockVerdict;  // mode "mock" only; default "trusted"; JS only
  }): Promise<void>;

  isSupported(): Promise<boolean>;    // false -> requests carry an explicit "unverified" marker

  /** iOS: generateKey + attestKey + POST /attest. Android: warm up the token provider. Idempotent. */
  attest(): Promise<void>;

  /** Main entry point: signs and sends the request, with KEY_UNKNOWN recovery. */
  attestFetch(
    input: string | URL,
    init?: Omit<RequestInit, "body"> & { body?: string | ArrayBuffer | Uint8Array },
  ): Promise<Response>;

  /** Advanced use: returns headers to attach to a request the app sends itself. Serialized per device (see D5). */
  signRequest(req: {
    method: string;
    path: string;                     // K8: percent-encoded path plus ?query, as sent
    body: Uint8Array | string;        // the EXACT bytes that will be sent
  }): Promise<Record<string, string>>;

  /** Deletes the local key; the next attest() registers a new one. */
  resetKey(): Promise<void>;
}

type AttestErrorCode =
  | "E_NOT_CONFIGURED" | "E_UNSUPPORTED" | "E_NONCE_TIMEOUT" | "E_ATTEST_REJECTED"
  | "E_TIMEOUT" | "E_KEY_INVALID" | "E_KEYCHAIN" | `E_NONCE_HTTP_${number}` | `E_INTEGRITY_${string}`;

/** Every client rejection is an AttestError. Messages never contain a URL. */
class AttestError extends Error { code: AttestErrorCode }

/** Maps a native rejection (an object with a `code`) to an AttestError; an unknown code gives E_ATTEST_REJECTED. */
function toAttestError(e: unknown): AttestError;
```

Behaviour:
- `configure` throws `E_NOT_CONFIGURED` for a `mode` outside `"real" | "mock"`, or a `baseUrl` that is not http(s) or has a trailing `/`. Concurrent `attest()` calls share one in-flight call. `attestFetch` signs and sends the same bytes, one request at a time (FIFO, one queue for all platforms); each network attempt (the KEY_UNKNOWN retry included) times out after `requestTimeoutMs` (default 30000, `0` disables) and rejects `E_TIMEOUT`, then the next queued call proceeds; an already-aborted `init.signal` rejects with the abort error before anything is signed, and a caller abort during the fetch rejects with the error `fetch` raises (`AbortError`); `requestTimeoutMs` must be a number from 0 to 2147483647 or `configure` rejects `E_NOT_CONFIGURED`, and it is not sent to the native module. `mockVerdict` selects the `X-Attest-Mock-Verdict` that the client sends in mock mode: it replaces the header only when the native module returned one, it is not sent to the native module, and an unknown value or a value with mode `real` rejects `E_NOT_CONFIGURED`. `requestTimeoutMs` covers only the fetch (headers, and the body of a 401 read for KEY_UNKNOWN), not signing, `attest()` or recovery: native timeouts bound those (10 s for the challenge and `POST /attest`, 30 s for Play Integrity, the OS limit for App Attest); a body other than a string, `ArrayBuffer` or `Uint8Array`, or a non-empty body on `GET`/`HEAD`, rejects `E_UNSUPPORTED` before anything is signed or sent. The module `computeHashHex` is not part of the public client (it exists for native tests only).
- `attestFetch` parses URLs itself and never uses the platform `URL` (React Native's `URL` does not implement `pathname`/`search`). Only http(s) is accepted. The path is percent-encoded with the WHATWG path set plus `|`, `^`, `[`, `]`, and the query with the WHATWG query set plus `{`, `}`, `|`, `^`, `` ` ``, `[`, `]`, `'` (the characters the native stacks would re-encode, so the signed PATH equals the wire bytes). Existing valid `%XX` sequences are kept as is (case preserved); a `%` not followed by two hex digits becomes `%25`; a `#fragment` is dropped. Dot segments (raw or `%2e`), backslashes and user info reject `E_UNSUPPORTED`. PATH and the sent URL come from the same parse. A `URL` object is read through `toString()`; on React Native, pass strings. A missing native module rejects `E_UNSUPPORTED`.
- `attestFetch` omits the `body` key from the fetch init when the body is empty (every method; signing still uses empty bytes). A non-empty body without a caller `Content-Type` (any header form, case-insensitive) gets `text/plain;charset=UTF-8` for a string and `application/octet-stream` for an `ArrayBuffer` or `Uint8Array`, because Android's React Native networking rejects a body without a content type. A caller-supplied `Content-Type` is kept unchanged.
- The package exports the default export `AttestClient` (also named), the values `AttestError` and `toAttestError`, and the types `AttestationMode`, `AttestErrorCode`, `AttestFetchInit`, `AttestMockVerdict`, `AttestClientConfigure` and `SignRequestParams`. Nothing else is public; the native module accessor is internal.
- `attestFetch(input, init?)` is the main API. `signRequest` stays for advanced use. `attest()` is idempotent.
- The key ID is stored in the Keychain on iOS. On Android there is no key; the token provider is cached.
- If the server answers `KEY_UNKNOWN`, the module deletes its local key, re-attests **once** and retries the request. The app never sees this.
- If the provider has expired on Android (`INTEGRITY_TOKEN_PROVIDER_INVALID`), the module re-prepares it once and retries.
- Every method except `configure` (`isSupported`, `attest`, `resetKey`, `signRequest`) rejects `E_NOT_CONFIGURED` when called before a successful `configure()`, on both platforms.
- On a device that does not support the platform proof, `attest()` does nothing and `signRequest` returns only `X-Attest-Platform: unverified` and `X-Attest-Nonce` (an explicit unverified marker, on both platforms). The server policy decides what to do with it.
- Android: `isSupported()` is `false` when Google Play services is unavailable. On a supported device a Play Integrity error rejects `E_INTEGRITY_<n>` (never a fallback to `unverified`), where `<n>` is the numeric `StandardIntegrityErrorCode` (for example `E_INTEGRITY_-19` is `INTEGRITY_TOKEN_PROVIDER_INVALID`). Every Play call times out after 30 s; a timeout, or a failure that carries no Play error code, rejects `E_ATTEST_REJECTED`. Android never rejects `E_KEY_INVALID`. A missing or non-numeric `androidCloudProjectNumber` in `real` mode is `E_NOT_CONFIGURED`. `mock` requires a debuggable app (`FLAG_DEBUGGABLE`), else `E_UNSUPPORTED`. `resetKey()` drops the cached provider. A challenge response that is not valid HTTP rejects `E_NONCE_HTTP_0`, as on iOS.
- iOS: `signRequest` on a supported device with no stored key rejects `E_KEY_INVALID` (the JS client recovers once, see above). A Keychain failure rejects `E_KEYCHAIN` and never falls back to `unverified`. `mock` works only in a `DEBUG` build; in any other build `configure` with mode `mock` rejects `E_UNSUPPORTED`. `resetKey()` deletes the stored key ID. The `POST /attest` request times out after 10 s and rejects `E_NONCE_TIMEOUT`; any other registration failure rejects `E_ATTEST_REJECTED`.

### 7.2 Request hashing spec (normative, the single most important contract) — K7, K8

```
clientHash = SHA-256( UTF8(METHOD) || 0x0A || UTF8(PATH) || 0x0A || UTF8(NONCE) || 0x0A || RAW_BODY_BYTES )
```

- `METHOD` is uppercase. `NONCE` is the server-issued single-use value.
- **PATH (K8)** is the request target as sent: the percent-encoded path plus `?query`. On the client this is `new URL(url).pathname + search`. The server uses `req.originalUrl`. Never decode or re-encode it.
- `RAW_BODY_BYTES` (K7) are the bytes on the wire after transfer decoding and before content decoding. **Do not** canonicalize the JSON, because Swift, Kotlin and JS serialise numbers and Unicode differently. If canonical JSON is ever needed, use RFC 8785 (JCS).
- The server hashes the raw body **before** any body parser runs (see §7.9).
- iOS signs `clientHash` with `generateAssertion`.
- Android puts `base64(clientHash)` in the Play Integrity `requestHash`. The limit is 500 bytes, so always send the hash, never the body.
- `test-vectors/hashing.json` holds at least 20 vectors (empty body, binary body, Unicode path, query strings, and `encoded-path-query` for K8). The Swift, Kotlin and TS implementations must all pass every vector in CI.

### 7.3 Headers — K6

| Header | Value |
|---|---|
| `X-Attest-Platform` | `ios` \| `android` \| `unverified` |
| `X-Attest-Nonce` | Server-issued nonce |
| `X-Attest-Key-Id` | iOS only |
| `X-Attest-Assertion` | iOS: base64 assertion |
| `X-Attest-Token` | Android: integrity token |
| `X-Attest-Mock-Verdict` | Only accepted when the server is in `mock` mode |

Unverified routing (K6): a missing `X-Attest-Platform`, the value `unverified`, an unknown platform, or a platform without a configured verifier gives an unverified verdict, which `onUnverified` decides. The middleware does not need the raw body for it. An unknown or unconfigured platform also calls `onError` once per `deps` object with cause `verifier_not_configured`. Exception: in `mode: "mock"`, an `ios` or `android` request with `X-Attest-Mock-Verdict` is evaluated even without hooks.

### 7.4 Server endpoints (provided by the middleware package) — K1, K9

- `GET /attest/challenge?purpose=attest|assert` returns `{ nonce, expiresAt }`. `purpose` defaults to `assert`; `attest` asks for a registration nonce. The nonce has a TTL of `nonceTtlSec` (default 5 minutes), is single use, and works only for its purpose. Another `purpose` value gives 400.
- `GET /attest/challenge` sends `Cache-Control: no-store`.
- `POST /attest` takes `{ keyId, attestation, nonce }` (iOS only, `purpose=attest` nonce) and returns `204`. `keyId` is 1 to 64 characters of base64 or base64url (an App Attest keyId is 44); any other value gives 400. Android has no `keyId` on this endpoint. It never overwrites an existing `keyId`.
- Protected routes are `app.post("/transfer", ...attest(deps, { policy }), handler)`. The verdict is available at `req.attest`.

Rate limits (M3): `RateLimiter` is `{ hit(key, limit, windowSec): Promise<boolean> }` (`true` means allowed), a fixed window per key. The default is `InMemoryRateLimiter({ maxKeys: 10_000 })`, which drops expired windows and then the oldest key when full. Pass `rateLimit: new RedisRateLimiter(redis, { prefix? })` (from `@attest-toolkit/store-redis`) when you run more than one process. Keys are `challenge:ip:<ip>`, `register:ip:<ip>`, `verify:ip:<ip>` and `register:key:<sha256 hex of keyId>`. IPv6 clients are keyed by their /64 (`<ip>` is `xxxx:xxxx:xxxx:xxxx::/64`); IPv4-mapped addresses and NAT64 (`64:ff9b::/96`) addresses are keyed as the embedded IPv4. `InMemoryRateLimiter` is per process and evicts across all key kinds when full: use `RedisRateLimiter` in production. The client IP comes from `config.trustProxy` with `proxy-addr` (the package behind Express `req.ip`); `false` uses the socket address, so a spoofed `X-Forwarded-For` has no effect. Behind a proxy or load balancer you must set `config.trustProxy`, otherwise all clients share one limit (they all appear as the proxy's address). The middleware never changes the app's `trust proxy` setting. The per-IP limit on `POST /attest` runs before the JSON body is parsed (after the 501 check), so unparseable or oversize bodies count. The per-`keyId` limit runs after the body is validated. The `keyId` budget is charged before proof of ownership, so a caller who knows a `keyId` can use up its hourly budget. This is accepted: a `keyId` is the hash of a key that only the device holds until it registers, the per-IP limit runs first, and the app can recover by calling `resetKey()` and then `attest()`, which registers a fresh key (and `keyId`). The client does not do this on 429 by itself. A limiter error gives 503 (K2).

Every non-2xx body is `{ error, reasons }` (K1). `verdict` appears only when `debug: true`, which production rejects.

| Condition | Status | `error` | `reasons` |
|---|---|---|---|
| Rate limit exceeded: `GET /attest/challenge` per IP, `POST /attest` per IP or per `keyId`, or a protected route per IP when `rateLimits.verifyPerIpPerMinute` is set | 429 | `rate_limited` | `[]` |
| Store or dependency failure, or a verifier hook throwing `AttestDependencyError` | 503 | `attest_unavailable` | `[]` |
| `POST /attest` with no iOS verifier configured | 501 | `verifier_not_configured` | `[]` |
| Invalid JSON or encoding, invalid request body, invalid `purpose`, or a body stream error | 400 | `invalid_request` | `[]` |
| Body did not arrive within `bodyTimeoutMs` | 408 | `request_timeout` | `[]` |
| `POST /attest` for a `keyId` that already exists | 409 | `key_exists` | `[]` |
| Body over the limit | 413 | `payload_too_large` | `[]` |
| `Content-Encoding` other than `identity` (on `POST /attest`: an encoding or charset that the JSON parser does not support) | 415 | `unsupported_media_type` | `[]` |
| `POST /attest` nonce or attestation rejected | 403 | `attest_denied` | the reason code |
| Policy result `deny` | 403 | `attest_denied` | `verdict.reasons` |
| Policy result `step-up` | 428 | `attest_step_up` | `verdict.reasons` |
| `reasons` contains `KEY_UNKNOWN` (any policy) | 401 | `attest_key_unknown` | `["KEY_UNKNOWN"]` |
| A proof for a configured platform is sent but the body was consumed before `attest()` | 403 | `attest_denied` | `["HASH_MISMATCH"]` |

Observability (O1). Both callbacks are optional in the middleware deps. A sync throw or an async rejection from either is swallowed and never changes the response. Neither the error message nor the cause is ever sent to the client.

```ts
onVerdict?: (event: {
  route: string;                    // req.baseUrl + route path, e.g. "/api/transfer"
  platform: "ios" | "android" | "unverified";
  action: "allow" | "step-up" | "deny";
  reasons: ReasonCode[];
  keyId?: string;
  latencyMs: number;
}) => void;

onError?: (err: unknown, ctx: {
  stage: "challenge" | "register" | "verify" | "body";
  cause: "dependency_failed" | "verifier_not_configured" | "proof_rejected" | "body_stream_error" | "trust_proxy_unset";
}) => void;
```

- `onVerdict` fires once for every request that reaches a policy decision: protected routes (including the `HASH_MISMATCH` branch) and `POST /attest` (`allow` on 204, `deny` on 403 or 409). It does not fire for the challenge or for the 400, 408, 413, 415, 429, 501 and 503 rows.
- `onError` fires once per internal failure: `dependency_failed` for a store or dependency error (503), including an `AttestDependencyError` thrown by a verifier hook (R8), `proof_rejected` when a verifier hook throws any other error, `verifier_not_configured` per §7.3, `body_stream_error` per §7.9. `trust_proxy_unset` (M16) fires once per router or `attest()` setup, with the stage of the first request, when a request carries `X-Forwarded-For` while `config.trustProxy` is `false` or `0` (on protected routes only when `verifyPerIpPerMinute` is set) (every client behind the proxy then shares one rate-limit bucket).

### 7.5 Verdict (public API, versioned, changes only in a major release) — K4, K5

```ts
type ReasonCode =
  | "NONCE_UNKNOWN" | "NONCE_REUSED" | "NONCE_EXPIRED"
  | "HASH_MISMATCH" | "SIGNATURE_INVALID" | "COUNTER_REGRESSED"
  | "KEY_UNKNOWN" | "APP_UNRECOGNIZED" | "DEVICE_INTEGRITY_LOW"
  | "TOKEN_EXPIRED" | "ENVIRONMENT_MISMATCH" | "UNSUPPORTED_DEVICE";

type Verdict = {
  trusted: boolean;                 // K4: the proof is valid and bound to this request; device and app level never change it
  platform: "ios" | "android";
  app: "genuine" | "unrecognized" | "unknown";
  device: "strong" | "standard" | "basic" | "none" | "unverified";
  risk: "low" | "medium" | "high";
  reasons: ReasonCode[];
  keyId?: string;
  raw: unknown;                     // untouched platform payload, for audits
};
```

`trusted = true` means that the proof is valid and bound to this request (K4). Device level and app level do not change `trusted`; `requirements.device` and `requirements.app` control them.

Reason classes (K5), exported as `REASON_CLASS: Record<ReasonCode, "hard" | "soft" | "unverified">`, so a new unclassified code is a compile error:

| Class | Codes | Effect |
|---|---|---|
| hard | `NONCE_UNKNOWN`, `NONCE_REUSED`, `NONCE_EXPIRED`, `HASH_MISMATCH`, `SIGNATURE_INVALID`, `COUNTER_REGRESSED`, `KEY_UNKNOWN`, `TOKEN_EXPIRED`, `ENVIRONMENT_MISMATCH` | The proof failed. Always deny. |
| soft | `APP_UNRECOGNIZED`, `DEVICE_INTEGRITY_LOW` | The proof is valid but describes a weaker app or device. The policy decides. |
| unverified | `UNSUPPORTED_DEVICE` | No proof was possible. `onUnverified` decides. |

iOS mapping: a key whose `rpIdHash` matched a configured app ID is `app: "genuine"` in every environment (development, TestFlight and production); the environment and validation category are enforced by `ENVIRONMENT_MISMATCH` (§7.8), not by `app`. A successful verification gives `trusted: true`, `device: "strong"`, `risk: "low"`.

Android mapping: `PLAY_RECOGNIZED` gives `app: "genuine"`; `UNRECOGNIZED_VERSION` gives `"unrecognized"` with `APP_UNRECOGNIZED` and stays trusted. A package-name or request-hash mismatch gives `trusted: false` and `risk: "high"`. A missing package name is a mismatch. Google can return `UNEVALUATED` without `appIntegrity.packageName`, for example when the device is not trustworthy: this gives `app: "unknown"`, `APP_UNRECOGNIZED` and `trusted: false`, so the policy always denies and never steps up. `requestPackageName` alone does not prove which app made the request. Device `none` adds `DEVICE_INTEGRITY_LOW`. `appAccessRiskVerdict.appsDetected` maps to `risk`: a controlling app gives `high`, a capturing app gives `medium`, anything else gives `low`. Freshness (A7): `requestDetails.timestampMillis` (a numeric string or number) older than `google.maxTokenAgeSec` (§7.8), or more than 10 s in the future, or missing or non-numeric, adds `TOKEN_EXPIRED` (hard) and gives `trusted: false`, `risk: "high"`. The check runs after the hash and package checks; reasons collect in that order. `GoogleVerifierConfig` is `{ packageName, cloudProjectNumber, maxTokenAgeSec? }`. An omitted `maxTokenAgeSec` means 60 (fail closed); a present value that is not a finite number greater than 0 makes `verifyAndroidToken` throw a `TypeError`.

### 7.6 Store interface — K9, K10, K11

```ts
type NoncePurpose = "attest" | "assert";

interface AttestKeyRecord {
  publicKey: string;
  counter: number;
  environment: "development" | "production";
  validationCategory?: number;
  createdAt: number;                // epoch ms
}

interface AttestStore {
  putNonce(nonce: string, ttlSec: number, purpose: NoncePurpose): Promise<void>;
  // atomic; a purpose mismatch returns "unknown" and does not consume the nonce
  consumeNonce(nonce: string, purpose: NoncePurpose): Promise<"ok" | "unknown" | "reused" | "expired">;
  // atomic; true = created, false = keyId already exists (never overwritten → 409 key_exists)
  saveKey(keyId: string, record: AttestKeyRecord): Promise<boolean>;
  getKey(keyId: string): Promise<AttestKeyRecord | null>;
  // atomic; counter = max(stored, next); false only when the key does not exist
  advanceCounter(keyId: string, next: number): Promise<boolean>;
}
```

Nonce rules: `putNonce` throws a `TypeError` when `ttlSec` is not a positive integer. After the TTL, `consumeNonce` returns `"expired"` (not `"unknown"`) until 2 × TTL after issue: the store keeps a tombstone until `expiresAt + ttl`. The memory store caps live nonces plus tombstones at `maxNonces` (default 100 000; `putNonce` throws above it), sweeps every 60 s (`new MemoryAttestStore({ maxNonces?, sweepIntervalMs? })`; `sweepIntervalMs` defaults to 60 000; `maxNonces` must be a positive integer and `sweepIntervalMs` an integer from 1 to 2147483647, otherwise the constructor throws a `TypeError`), and has `close()` to stop the sweep timer.

Redis store: `new RedisAttestStore(redis, { prefix?: string /* "attest:", must end with ":" */, keyTtlSec?: number })`. Keys are `${prefix}nonce:<n>` and `${prefix}key:<id>`; each script and `MULTI` touches one key, so Cluster atomicity holds without a hash tag. `RedisRateLimiter` keys are `${prefix}rl:<key>` (for example `${prefix}rl:verify:ip:<ip>`). A nonce key lives for 2 × TTL (live window, then tombstone reporting `"expired"`). Scripts are registered with `defineCommand`; a Lua TTL of `-1` counts as expired; `exec()` command errors are thrown. `getKey` returns `null` for a record without a public key, with an `environment` other than `"development"` or `"production"`, or with a `counter` that is not a non-negative integer, so the device re-attests. `keyTtlSec` sets an expiry on key records (set on save, refreshed on `advanceCounter`). Minimum Redis version: 4.0.0. The scripts use `HSET` with several field/value pairs (4.0.0; `HSET` itself is 2.0.0), `PTTL` (2.6.0), `TTL` (1.0.0; its `-2` for a missing key since 2.8), `EXPIRE` without options, `INCR`, `HGET`, `EXISTS` (one key), and `EVAL`/`EVALSHA` (2.6.0). `EXPIRE ... NX` (7.0.0) is not used. Upgrade note: rc.0 keys are not migrated, so devices re-attest and in-flight nonces expire.

Counter rule (K10, ruling R1): the store does not check an expected value, so parallel assertions from one device never give a false `COUNTER_REGRESSED`. The single-use nonce blocks replay. `advanceCounter` sets `max(stored, next)`. The regression check (`next > stored`) runs in the verifier against the counter `getKey` read; a later request with an older counter gives `COUNTER_REGRESSED`. `advanceCounter` returning `false` means the key was deleted meanwhile and gives `KEY_UNKNOWN`.

### 7.7 Policy — K2, K3, K4

```ts
const policy = require({ app: "genuine", device: ["strong", "standard"] })
  .onUnverified("deny")
  .onFail("step-up");

app.post("/transfer", ...attest(deps, { policy }), handler);
```

`policy` is a builder (`.build()` optional) or a plain `PolicyConfig` (K3). `requirements` takes `app` and `device` only; K4 removed the `trusted` requirement. An invalid policy throws when `attest()` is called. The middleware calls `next()` only when the result is `allow` (K2).

Hard reasons (§7.5) always deny, overriding both `onUnverified` and `onFail`. Any other `trusted: false` verdict whose `device` is not `"unverified"` also denies, whatever `onFail` says: an invalid proof is never admitted or stepped up. `onUnverified` decides only `device: "unverified"` verdicts. `onFail` applies to a `trusted: true` verdict that misses a requirement (`requirements.app` or `requirements.device`), for example Android `UNRECOGNIZED_VERSION`.

A client can always omit its proof, either with no `X-Attest-Platform` header or with `unverified`, and so receive `onUnverified`. The effective floor for an attacker is therefore `onUnverified`, not deny. On routes where proof is required, use `onUnverified("deny")`.

### 7.8 Config — K12, K13

One Zod schema, `attestServerConfigSchema`, is the single source. `resolveServerConfig(input)` parses it when `createAttestRouter`, `attest()` or `attestMiddleware()` is called; an invalid config throws `TypeError("attest: invalid config: …")`. Unknown keys are rejected.

| Field | Type | Default |
|---|---|---|
| `mode` | `"mock" \| "real"` | required |
| `nonceTtlSec` | integer, 10–600 | `300` |
| `apple.teamId` + `apple.bundleId` | strings, set together; `teamId` has no dot | — |
| `apple.appIds` | `TEAMID.bundle.id` strings; merged with `teamId.bundleId`, de-duplicated, at least one | `[]` |
| `apple.allowDevelopmentEnvironment` | boolean | `false` |
| `apple.allowedValidationCategories` | integer[] (non-empty, 0 – 2³²−1) | `[4]` |
| `google.packageName` | string | — |
| `google.cloudProjectNumber` | digit string; informational, not used by verification | — |
| `google.maxTokenAgeSec` | integer, 1–600 | `60` |
| `bodyLimitBytes` | integer ≥ 0 | `102400` |
| `debug` | boolean | `false` |
| `trustProxy` | boolean \| integer ≥ 0 \| string | `false` |
| `rateLimits.challengePerIpPerMinute` | integer ≥ 1 | `120` |
| `rateLimits.registerPerIpPerMinute` | integer ≥ 1 | `30` |
| `rateLimits.registerPerKeyIdPerHour` | integer ≥ 1 | `10` |
| `rateLimits.verifyPerIpPerMinute` | integer ≥ 1, optional | unset (no limit) |

- Removed in 1.0: the top-level `allowDevelopmentEnvironment`, `deps.googleConfig` and `deps.googleDecode` (use `config.google` and `googleHooks`), and the `APPLE_TEAM_ID` / `APPLE_BUNDLE_ID` environment fallbacks.
- I9: when `rateLimits.verifyPerIpPerMinute` is set, each request that reaches a verifier on an `attest()` / `attestMiddleware()` route counts against `verify:ip:<ip>` (same limiter, IP keying and 429 `rate_limited` as the challenge). Routes share the verify budget only when built from the same deps object or the same `rateLimit`: build deps once and reuse them, or pass `rateLimit`. The Android token must match `/^[A-Za-z0-9_.-]{1,16384}$/` (the Standard API token is documented only as signed and encrypted, so only charset and length are checked; the segment count is to be tightened after B6 records a real Standard token); otherwise the verdict is `SIGNATURE_INVALID` and `decodeToken` is not called.
- M1: `createGoogleApiDecodeHooks` exposes `packageName` on its hooks. `resolveAttestSetup` throws a `TypeError` when `googleHooks.packageName` is set and differs from `config.google.packageName`.
- Verifiers: `appleHooks` needs `config.apple`; `googleHooks` needs `config.google`. `mode: "real"` needs at least one configured verifier. Each Apple app ID is tried in turn on an app ID mismatch.
- Apple environment and validation category (A5). The environment comes from the attestation's AAGUID (`appattestdevelop` = development, `appattest` + seven `0x00` = production). The validation category is Apple's `apple_validation_category_01` (UInt32) in the `extensions` CBOR map of the attestation's authenticator data (Apple, "Validating apps that connect to your server": 2 = TestFlight, 3 = development signing, 4 = App Store). `AppleVerifierConfig` is `{ appIds, allowDevelopmentEnvironment, allowedValidationCategories }`; the hooks pass the list to node-app-attest as `authenticatorExtensions.allowedValidationCategories`.
  - `POST /attest`: a development attestation when `allowDevelopmentEnvironment` is `false`, or a category not in `allowedValidationCategories`, gives 403 `attest_denied` with `["ENVIRONMENT_MISMATCH"]`. The key record stores `environment` and, when present, `validationCategory` (§7.6). An attestation without the category extension is accepted and stores no `validationCategory`.
  - Assertions: a stored `development` key when `allowDevelopmentEnvironment` is `false`, or a stored `validationCategory` that is no longer in `allowedValidationCategories`, gives `ENVIRONMENT_MISMATCH` (hard, §7.5).
  - Production default `[4]` (App Store only; the owner accepted this default, O4). UAT uses `[2, 4]` so TestFlight builds register.
  - Real-mode development with a dev-signed build (category 3) needs `allowedValidationCategories` to include `3` (for example `[3, 4]`) as well as `allowDevelopmentEnvironment: true`; otherwise registration gives 403 `ENVIRONMENT_MISMATCH`. Never include `3` in production.
- Production guardrail: startup fails when mock is on, when `apple.allowDevelopmentEnvironment` is true, when `apple.allowedValidationCategories` includes 3 (development-signed), or when `debug` is true, unless `NODE_ENV` is on the allow-list below.
- Mock mode (K13) needs `mode: "mock"` and `ATTEST_ALLOW_MOCK=1`. `NODE_ENV` must be `development`, `test` or `sit` (allow-list, case-insensitive). The guardrail runs in `createAttestRouter`, `attest()` and `attestMiddleware()`. Client: the mock branch exists only in debug builds (`#if DEBUG`, `FLAG_DEBUGGABLE`, `__DEV__`).

### 7.9 Body contract — K6, K7

`attest()` returns `[rawBodyCapture(...), verify]`. `rawBodyCapture({ limitBytes, timeoutMs, onError? })` checks, in order:

1. `Content-Encoding` is present and is not `identity` (trimmed, case-insensitive) → 415 `unsupported_media_type`. This comes first because a global parser may already have decoded the body.
2. `req.attestRawBody` is already set (by `attestRawBodyVerify`) → continue.
3. The request routes to the unverified verdict (§7.3: platform absent, `unverified`, unknown, or without a configured verifier) → continue without capture (K6). The stream stays readable for downstream parsers.
4. The body was already consumed by an upstream parser → continue; a proof then gives `HASH_MISMATCH`.
5. Otherwise capture the body:
   - over `limitBytes` (`AttestOptions.bodyLimitBytes`, else `config.bodyLimitBytes`) → 413 `payload_too_large` with `Connection: close`. Up to 1 MiB more is drained and discarded so the client can read the response;
   - not complete within `timeoutMs` (`AttestOptions.bodyTimeoutMs`, default `10_000`, must be `> 0`) → 408 `request_timeout` with `Connection: close`;
   - a stream error → `onError(err, { stage: "body", cause: "body_stream_error" })`, then 400 `invalid_request` if the response is not sent yet. A client abort (`req.aborted` or `ECONNRESET`) is not reported and gets no response.

Apps with a global JSON parser use `app.use(express.json({ verify: attestRawBodyVerify }))`, which keeps a copy of the raw bytes for hashing.

After `allow`, when the request is `application/json` (any parameters) and no parser has run (`req._body` unset), the middleware sets `req.body` from the captured bytes (`{}` for an empty body) and sets `req._body = true`. Invalid JSON, or JSON that is not an object or array (`null`, a number, a string), gives 400 `invalid_request`, no `onVerdict` event, and the handler does not run. Other content types leave `req.body` untouched.

### 7.10 Packaging — K14, K15

- **K14 (implemented):** ESM-only. The exports map has the conditions `types`, `import` and `default`, so Node ≥ 24 `require(esm)` works. `engines.node >= 24` in each server package.
- **K15 package names: Decided.** All packages are scoped as `@attest-toolkit/*` (for example `@attest-toolkit/core`). The unscoped names can collide on npm. Directories and the CocoaPods pod name (`attest-native`) do not change.

### 7.11 Dependency errors and the Google decoder (R8, A8)

`@attest-toolkit/core` exports `class AttestDependencyError extends Error` (constructor `(message, { cause? })`). A verifier hook throws it when a dependency is unavailable. `AttestDependencyError.is(e)` is the check the verifiers use instead of `instanceof`: it reads a non-enumerable `Symbol.for("attest-toolkit.AttestDependencyError")` brand, so an error from a second copy of `@attest-toolkit/core` still counts. `verifyIosAttestation`, `verifyIosAssertion` and `verifyAndroidToken` rethrow it instead of mapping it to `SIGNATURE_INVALID`, so the middleware answers 503 `attest_unavailable` and reports `onError` with `cause: "dependency_failed"`. A `decodeToken` result that is `null`, a non-object, or an array gives `SIGNATURE_INVALID`. Any other hook error still gives `SIGNATURE_INVALID` plus `proof_rejected`.

`@attest-toolkit/google` exports `createGoogleApiDecodeHooks({ credentials?, packageName, timeoutMs = 5000, client? })`, which calls Google's `decodeIntegrityToken` through the optional peer `@googleapis/playintegrity`. HTTP 400 from the Play Integrity endpoint (`playintegrity.googleapis.com`, or an error with no request URL) is a plain error (`SIGNATURE_INVALID`). A 400 from any other host, such as the OAuth token endpoint (`oauth2.googleapis.com`), or an OAuth error body (`invalid_grant`, `invalid_client`, `unauthorized_client`) means our service-account credentials failed (revoked key, deleted account, clock skew), so it is a dependency error. `timeoutMs` must be a positive integer no greater than 2147483647; otherwise `createGoogleApiDecodeHooks` throws `TypeError` at creation. The client is built with `new auth.JWT({ email, key, keyId, scopes })` (plus `universeDomain` and `quotaProjectId` when the JSON has non-empty `universe_domain` and `quota_project_id` strings) from the service-account JSON (`GoogleAuth({ credentials })` and `fromJSON` print deprecation warnings). Only service-account keys are accepted (`client_email` and `private_key` non-empty strings, `type` absent or `service_account`); anything else, such as `external_account` or `authorized_user`, throws `TypeError` at creation. Exactly one of `credentials` and `client` is required (neither or both throws `TypeError("@attest-toolkit/google: pass exactly one of credentials or client")` at creation). `client` is the supported route for non-key auth, such as Application Default Credentials or Workload Identity Federation: pass a ready client, e.g. `playintegrity({ version: "v1", auth: new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/playintegrity"] }) })`; no credential parsing or service-account checks run for it. A timeout, a network error, HTTP 401, 403, 404, 429 or 5xx, or a missing peer throws `AttestDependencyError`. Ruling: 401, 403 and 404 mean our credentials or package name are wrong, which is not the client's fault, so they are dependency errors.

### 7.12 Exported API (I5)

The exports below are the whole public surface of each package. `src/api-surface.test.ts` in each package asserts the runtime keys of the built entry and the type names it declares: for the server packages, the names in the final `export { … }` clause of `dist/index.d.ts`; for native, the exports of `lib/typescript/index.d.ts` read with the TypeScript compiler API. Every other helper is internal and may change in any release. A symbol is kept when SPEC names it (§7.1 to §7.11), when `docs/integration.md`, `docs/snippets/*` or `examples/*/src` use it, or when core exports it for a sibling `@attest-toolkit/*` package. Types follow their values: a type is kept when a kept signature names it. Each package also exports `./package.json` (M7).

`@attest-toolkit/core`

| Export | Why public |
|---|---|
| `computeClientHash`, `concatClientHashPayload`, `encodeClientHashBase64` | Request hash (§7.2); imported by the apple and google packages |
| `ATTEST_HEADERS` | Header names (§7.3); imported by the middleware |
| `verdictSchema` | Verdict shape (§7.5); imported by the middleware |
| `attestServerConfigSchema`, `resolveServerConfig` | Config schema and parser (§7.8) |
| `iosAttestBodySchema` | `POST /attest` body schema; imported by the middleware |
| `require` | Policy builder (§7.7); used in `docs/integration.md` and `examples/bank-server` |
| `resolvePolicy`, `evaluatePolicy`, `unverifiedVerdict` | Policy evaluation (§7.7); imported by the middleware |
| `REASON_CLASS` | Hard, soft and unverified reasons (§7.5, §7.7); imported by the google package |
| `assertProdGuardrails`, `isDevEnvironment` | Start-up checks (§8); used by the middleware and `examples/bank-server` |
| `generateNonce`, `challengeExpiresAt` | Challenge helpers used by the middleware |
| `AttestDependencyError` | §7.11 |
| Types `Verdict`, `ReasonCode`, `PolicyAction`, `AttestStore`, `AttestKeyRecord`, `ConsumeNonceResult`, `NoncePurpose`, `AttestServerConfig`, `ResolvedAttestServerConfig`, `PolicyConfig`, `PolicyInput`, `PolicyBuilder`, `PolicyRequirements`, `DeviceLevel`, `AppLevel`, `GuardrailEnv` | Named by the signatures above |

`@attest-toolkit/apple`: `verifyIosAttestation`, `verifyIosAssertion`, `createNodeAppAttestHooks`; types `AppleVerifierConfig`, `AppleVerifyHooks`.

`@attest-toolkit/google`: `verifyAndroidToken`, `createPlayIntegrityDecodeHooks`, `createGoogleApiDecodeHooks`; types `GoogleVerifierConfig`, `GoogleDecodeHooks`, `PlayIntegrityPayload`, `GoogleApiDecodeOptions`, `PlayIntegrityClientLike`.

`@attest-toolkit/middleware-express`

| Export | Why public |
|---|---|
| `createAttestRouter`, `attest`, `attestMiddleware` | §7.4 |
| `attestRawBodyVerify`, `rawBodyCapture` | §7.9 |
| `InMemoryRateLimiter` | §7.4 (rate limits) |
| Types `RateLimiter`, `AttestOptions`, `CreateAttestRouterOptions`, `AttestMiddlewareDeps`, `AttestRequest`, `AttestVerdictEvent`, `OnAttestError`, `AttestErrorContext`, `AttestErrorCause`, `AttestStage`, `InMemoryRateLimiterOptions` | Named by the signatures above (`req.attest`, `onVerdict`, `onError`) |

`@attest-toolkit/store-memory`: `MemoryAttestStore`; type `MemoryAttestStoreOptions`.

`@attest-toolkit/store-redis`: `RedisAttestStore`, `RedisRateLimiter`; types `RedisAttestStoreOptions`, `RedisRateLimiterOptions`. The Lua scripts are internal.

`@attest-toolkit/native`: `AttestClient` (also the default export), `AttestError`, `toAttestError`; types `AttestationMode`, `AttestErrorCode`, `AttestFetchInit`, `AttestMockVerdict`, `AttestClientConfigure`, `SignRequestParams` (§7.1).

## 8. Environments

| Env | Mode | Server config |
|---|---|---|
| dev | `mock` | Simulators allowed; verdict comes from `X-Attest-Mock-Verdict` |
| SIT | `mock` | Same, but the full flow runs, including the deny, step-up and `KEY_UNKNOWN` paths, selected with `configure({ mockVerdict })` |
| UAT | `real` | `allowDevelopmentEnvironment: false`; Apple validation category **2 (TestFlight)**: `allowedValidationCategories: [2, 4]`; Play internal testing builds |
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
- **Store tests:** a concurrency test fires 100 parallel `consumeNonce` calls and 20 parallel `saveKey` calls for one key, and exactly one of each must win; 100 parallel `advanceCounter` calls end at the maximum.
- **E2E:** Maestro flows on a real iPhone and a real Android phone, run manually before each release. SIT runs the same flows in mock mode in CI.
- **Coverage gate:** at least 90% on `@attest-toolkit/core`.

## 11. Milestones and acceptance criteria

1. **Core (week 1).** `@attest-toolkit/core` types, hashing implementation, zod schemas, store interface and memory store.
   - Accept when all hashing vectors pass in TS, the memory store passes the concurrency test, and there are no `node:*` imports in core.
2. **iOS end to end (week 2).** Swift TurboModule, `@attest-toolkit/apple`, Express middleware, the challenge and attest endpoints.
   - Accept when the hashing vectors pass in Swift and a real iPhone registers and gets `trusted: true` on `/transfer`. A replayed request gets `NONCE_REUSED` and a lowered counter gets `COUNTER_REGRESSED`.
3. **Android (week 3).** Kotlin module and `@attest-toolkit/google` with verdict mapping.
   - Accept when the hashing vectors pass in Kotlin and a real Android phone gets `trusted: true`. A changed body gets `HASH_MISMATCH`.
4. **Hardening (week 4).** Key-loss recovery, rate limits, Redis store, the unverified path, mock mode and environment guardrails.
   - Accept when wiping the server's key store leads to an automatic re-attest and the request succeeds, the Redis store passes the concurrency test, and the prod config with mock mode fails to boot.
5. **Demo (week 5).** `examples/bank-host` and `bank-server`, the response debug panel, and the threat-model README.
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
