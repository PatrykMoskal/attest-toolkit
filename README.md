# attest-toolkit

Open-source trust layer for React Native: **App Attest** (iOS) and **Play Integrity** (Android) behind one TurboModule, one server `Verdict`, atomic nonce replay protection, declarative policy, and Express middleware.

See [SPEC.md](./SPEC.md) for the full contract and milestones.

## Packages

| Package | Role |
|---------|------|
| `attest-native` | React Native TurboModule (Swift / Kotlin) |
| `attest-core` | Hashing, verdict types, policy, schemas (WebCrypto only) |
| `attest-apple` | iOS verification (wraps `node-app-attest`) |
| `attest-google` | Android verification (Play Integrity decode) |
| `attest-store-memory` | In-memory nonce/key store |
| `attest-store-redis` | Redis store with Lua atomic ops |
| `attest-middleware-express` | Challenge, registration, protected routes |

## Quickstart

```bash
pnpm install
pnpm build
pnpm test
```

### Demo bank (mock attestation)

```bash
pnpm run demo:server          # builds deps if needed, starts on :3001
pnpm run stop:demo            # if you see "Port 3001 is already in use"
pnpm --filter bank-host start
pnpm --filter bank-host ios   # or android
```

See [examples/bank-host/README.md](./examples/bank-host/README.md).

## Body handling

`attest-middleware-express` hashes the raw request body, so it must see the body stream first.

- Mount `attest()` before any body parser on protected routes. A body already consumed by an upstream parser (for example a global `express.json()`) is denied with `HASH_MISMATCH`.
- `attest()` rejects bodies larger than `bodyLimitBytes` (default `102400`) with `413`. The option applies to `attest()`, not to `attestMiddleware()`.
- `POST /attest` (from `createAttestRouter`) parses its own JSON with a 64kb limit, so it works with or without an app-level parser.

## Threat model

[docs/threat-model.md](./docs/threat-model.md)

## Environments

| Env | Client `mode` | Server |
|-----|---------------|--------|
| dev / SIT | `mock` | `mode: mock`, mock verdict header allowed |
| UAT / prod | `real` | `mode: real`, prod guardrails enforced |

Production servers **refuse to start** with `mode=mock` or `allowDevelopmentEnvironment=true` (`assertProdGuardrails`).

## Hashing

Normative spec: [docs/hashing-spec.md](./docs/hashing-spec.md). Shared vectors: [test-vectors/hashing.json](./test-vectors/hashing.json).

## Prerequisites (real devices)

Apple Developer App Attest, Play Integrity API, Node 24+, pnpm, real iPhone and Android for UAT.

## License

MIT