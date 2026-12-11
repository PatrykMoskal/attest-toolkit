# @attest-toolkit/store-memory

In-memory `AttestStore` for attest-toolkit. For development and tests, with one process only.

```bash
npm install @attest-toolkit/store-memory
```

## API

| Export | Purpose |
|---|---|
| `MemoryAttestStore` | Store for nonces and device keys. Call `close()` to stop its timer. |
| Type `MemoryAttestStoreOptions` | Constructor options. |

```ts
import { MemoryAttestStore } from "@attest-toolkit/store-memory";

const store = new MemoryAttestStore({ maxNonces: 100_000 });
```

## Options

| Option | Default |
|---|---|
| `maxNonces` | `100000` (live nonces plus tombstones) |
| `sweepIntervalMs` | `60000` |

## Errors

| Error | When |
|---|---|
| `TypeError` | `putNonce` gets a `ttlSec` that is not a positive integer. |

State is lost on restart and is not shared between processes. Use [@attest-toolkit/store-redis](https://github.com/PatrykMoskal/attest-toolkit/blob/main/packages/attest-store-redis) in production.

MIT. Node 24 or later. Contract: [SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.
