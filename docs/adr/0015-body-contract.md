# Body contract

## Status

Accepted

## Context

The hash covers the wire bytes (ADR 0003). Compression, a global JSON parser or
an early body read can break that. After the proof passes, handlers still need
`req.body`. Source: K7, K6.

## Decision

`rawBodyCapture({ limitBytes, timeoutMs, onError?, skipCapture? })` checks in this order
(SPEC.md section 7.9):

1. `Content-Encoding` other than `identity`: 415 `unsupported_media_type`.
2. `req.attestRawBody` already set by `attestRawBodyVerify`: continue.
3. Unverified route (ADR 0016): continue without capture.
4. Body already consumed upstream: continue. A proof gives `HASH_MISMATCH`.
5. Otherwise capture. Over the limit gives 413. A timeout gives 408. A stream
   error gives 400 and `onError` with `body_stream_error`.

After `allow`, for `application/json` with no parser run, the middleware sets
`req.body` from the bytes and sets `req._body = true`. Invalid JSON, or JSON
that is not an object or array, gives 400 and the handler does not run.

## Consequences

- Protected routes cannot take compressed request bodies. The client hashes
  the bytes it sends, so clients must send them uncompressed. A proxy must
  not decompress them.
- A global `express.json()` needs `{ verify: attestRawBodyVerify }`.
- Limits come from `bodyLimitBytes` (default 102400) and `bodyTimeoutMs`
  (default 10000).
