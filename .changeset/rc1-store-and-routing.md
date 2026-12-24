---
"@attest-toolkit/store-memory": patch
"@attest-toolkit/store-redis": patch
"@attest-toolkit/middleware-express": patch
"@attest-toolkit/apple": patch
"@attest-toolkit/native": patch
---

- Memory store: the constructor throws a `TypeError` when `maxNonces` is not a positive integer or `sweepIntervalMs` is not an integer from 1 to 2147483647. Before, `NaN` removed the nonce cap silently.
- Redis store: `getKey` returns `null` for a key record whose `environment` is missing or unknown, or whose `counter` is not a non-negative integer, so the device re-attests. Before, such a record counted as a production key, or switched off the counter check.
- Redis store: string replies (ioredis `stringNumbers: true`) are accepted.
- Middleware: a missing verifier is reported to `onError` once per `deps` object. Before, only the first router in a process was told.
- Middleware: `POST /attest` answers every JSON parser error with `{ error, reasons }`. Before, an unsupported encoding or charset gave an HTML page.
- Apple verifier: an attestation whose `environment` is neither `production` nor an allowed `development` gives `ENVIRONMENT_MISMATCH`. Only custom hooks can return such a value.
- Native: `configure` with a `baseUrl` that is not a string rejects `E_NOT_CONFIGURED`. `resetKey()` waits for a running `attest()`.
