# Single-use nonce

## Status

Accepted

## Context

A signed request can be replayed unless the server issues a fresh value that
works once. The check must be atomic, or two requests can both use the same
nonce. Source: SPEC.md section 9 (D4), K9.

## Decision

- `GET /attest/challenge?purpose=attest|assert` returns `{ nonce, expiresAt }`
  with `Cache-Control: no-store`. The TTL is `nonceTtlSec` (default 300).
- `AttestStore.putNonce(nonce, ttlSec, purpose)` stores the nonce.
  `consumeNonce(nonce, purpose)` returns `"ok"`, `"unknown"`, `"reused"` or
  `"expired"`. The call is atomic.
- A purpose mismatch returns `"unknown"` and does not consume the nonce. See
  ADR 0017.
- The memory store (`MemoryAttestStore`) and the Redis store
  (`RedisAttestStore`) keep a tombstone until 2 x TTL, so a late nonce gives
  `"expired"`, not `"unknown"`.
- The challenge route has a per-IP rate limit (`rateLimits.challengePerIpPerMinute`).

## Consequences

- Each protected request needs a nonce. The client pays one extra round trip.
- With more than one server process, a host must use `RedisAttestStore` and
  `RedisRateLimiter`. See [integration.md](../integration.md).
- A nonce is for one request. A client cannot reuse it.
