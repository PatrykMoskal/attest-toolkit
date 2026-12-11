# Raw body hash

## Status

Accepted

## Context

A signature must bind a proof to one request. If the server hashes a parsed
and re-serialized body, Swift, Kotlin and JS give different bytes for the same
JSON. The proof then fails or, worse, covers a different body. Source: SPEC.md
section 9 (D3), K7, K8.

## Decision

The client hash is `SHA-256(METHOD 0x0A PATH 0x0A NONCE 0x0A RAW_BODY_BYTES)`.
The full rules are in [hashing-spec.md](../hashing-spec.md) and SPEC.md
section 7.2.

- The body bytes are the bytes on the wire after transfer decoding and before
  content decoding. The JSON is never canonicalized.
- PATH is the request target as sent. The server uses `req.originalUrl`
  (K8).
- `attest()` returns `[rawBodyCapture(...), verify]`. `rawBodyCapture`
  reads the bytes before any parser runs.
- `attestRawBodyVerify` keeps the bytes for apps with a global
  `express.json({ verify })`.
- A `Content-Encoding` other than `identity` gives 415 (see ADR 0015).

## Consequences

- A host must put `attest()` before any body parser on protected routes, or
  use `attestRawBodyVerify`. A body that an upstream parser already consumed
  gives `HASH_MISMATCH`.
- A proxy that re-encodes the body breaks the proof.
- The client must send the exact bytes it signed. `attestFetch` does this.
  `signRequest` leaves it to the app.
