# attestFetch entry point

## Status

Accepted

## Context

With `signRequest` as the main API, each app had to sign the exact bytes,
build the path, and recover from `KEY_UNKNOWN` itself. Most got one of these
wrong. Source: K16, K8.

## Decision

`AttestClient.attestFetch(input, init?)` in `@attest-toolkit/native` is the main API.
It does the following in order:

1. Parses the URL itself. It does not use the platform `URL`. Only http(s)
   works.
2. Builds PATH as the percent-encoded path plus `?query` (K8).
3. Rejects `E_UNSUPPORTED` for a body that is not a string, `ArrayBuffer` or
   `Uint8Array`, before it signs or sends.
4. Gets a nonce, signs the exact bytes and sends them. Requests run on a
   `FifoQueue` (ADR 0005).
5. On `attest_key_unknown`, calls `resetKey()` and `attest()`, then retries
   once (ADR 0009).

`signRequest` stays for advanced use. `resetKey()` and an idempotent
`attest()` are part of the API.

## Consequences

- A host calls `configure()` once, then `attestFetch`. Methods before
  `configure()` reject `E_NOT_CONFIGURED`.
- `Blob`, `FormData` and streams are not supported.
- A `Uint8Array` or `ArrayBuffer` body must not change until the request
  settles. If it does, signing and sending see different bytes.
- A host that uses its own HTTP client must use `signRequest` and send the
  same bytes.
