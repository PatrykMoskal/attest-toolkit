# @attest-toolkit/core

Shared types, policy builder, config schema and request hashing for attest-toolkit.

```bash
npm install @attest-toolkit/core
```

## API

| Export | Purpose |
|---|---|
| `require(requirements)` | Policy builder. Chain `.onUnverified(action)`, `.onFail(action)`, `.build()`. |
| `resolvePolicy`, `evaluatePolicy`, `unverifiedVerdict`, `REASON_CLASS` | Policy evaluation. Each reason code is hard, soft or unverified. |
| `attestServerConfigSchema`, `resolveServerConfig` | Zod config schema and its parser. |
| `validateProdGuardrails`, `assertProdGuardrails`, `isDevEnvironment` | Production start-up checks. |
| `AttestDependencyError` | Thrown by a verifier hook when a dependency fails. Check with `AttestDependencyError.is(e)`. |
| `computeClientHash`, `computeClientHashHex`, `concatClientHashPayload`, `encodeClientHashBase64` | Request hash. See [hashing-spec.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/docs/hashing-spec.md). |
| `generateNonce`, `challengeExpiresAt` | Nonce helpers. |
| `ATTEST_HEADERS` | Header names. |
| Types `Verdict`, `ReasonCode`, `PolicyAction`, `AttestStore`, `AttestKeyRecord`, `AttestServerConfig` | Public types. |

```ts
import { require } from "@attest-toolkit/core";

const policy = require({ app: "genuine", device: ["strong", "standard"] })
  .onUnverified("deny")
  .onFail("step-up");
```

## Options

Server config fields are in [SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.8. Policy requirements are `app` (`"genuine"`, `"unrecognized"`, `"unknown"`) and `device` (`"strong"`, `"standard"`, `"basic"`, `"none"`, `"unverified"`).

## Errors

| Error | When |
|---|---|
| `TypeError("attest: invalid config: …")` | The config fails `attestServerConfigSchema`. |
| `Error` from `assertProdGuardrails` | Mock mode, debug or a development setting in production. |
| `AttestDependencyError` | A verifier dependency is down. The middleware answers 503. |

MIT. Node 24 or later. Contract: [SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.
