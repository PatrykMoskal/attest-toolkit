---
"@attest-toolkit/store-memory": patch
"@attest-toolkit/store-redis": patch
"@attest-toolkit/middleware-express": patch
---

- Memory store: the constructor throws a `TypeError` when `maxNonces` is not a positive integer or `sweepIntervalMs` is not an integer from 1 to 2147483647. Before, `NaN` removed the nonce cap silently.
- Redis store: `getKey` returns `null` for a key record whose `environment` is missing or unknown, so the device re-attests. Before, such a record counted as a production key.
- Middleware: a missing verifier is reported to `onError` once per `deps` object. Before, only the first router in a process was told.
