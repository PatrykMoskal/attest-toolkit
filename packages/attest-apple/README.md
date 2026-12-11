# @attest-toolkit/apple

iOS App Attest verification for attest-toolkit. It wraps `node-app-attest`.

```bash
npm install @attest-toolkit/apple
```

## API

| Export | Purpose |
|---|---|
| `createNodeAppAttestHooks()` | Production hooks. Pass them as `appleHooks` to the middleware. |
| `verifyIosAttestation` | Verify a registration (`POST /attest`). |
| `verifyIosAssertion` | Verify a request assertion. |
| Types `AppleVerifierConfig`, `AppleVerifyHooks` | Verifier config and hook types. |

```ts
import { createNodeAppAttestHooks } from "@attest-toolkit/apple";

const deps = {
  // …store, config
  config: { mode: "real" as const, apple: { appIds: ["TEAMID.com.example.app"] } },
  appleHooks: createNodeAppAttestHooks(),
};
```

## Options

Set these in `config.apple` ([SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.8).

| Option | Default |
|---|---|
| `appIds` | none (at least one needed; or `teamId` + `bundleId`) |
| `allowDevelopmentEnvironment` | `false` |
| `allowedValidationCategories` | `[4]` (App Store). Use `[2, 4]` for TestFlight. |

## Errors

Verification results are reason codes on the verdict, for example `SIGNATURE_INVALID`, `COUNTER_REGRESSED`, `ENVIRONMENT_MISMATCH` and `HASH_MISMATCH` ([SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.5). A store failure becomes `AttestDependencyError`.

MIT. Node 24 or later. Contract: [SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.
