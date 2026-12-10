# Serialize signing

## Status

Accepted

## Context

An App Attest assertion carries a counter. Concurrent requests from one device
can reach the server out of order. Source: SPEC.md section 9 (D5), K10.

## Decision

- The server never checks an expected counter value. `advanceCounter(keyId,
  next)` is atomic and sets `max(stored, next)`. It returns `false` only when
  the key does not exist (ADR 0017).
- The verifier checks `next > stored` against the counter that `getKey` read.
  A lower counter gives `COUNTER_REGRESSED` (hard).
- The client signs one request at a time. `attestFetch` runs on a `FifoQueue`
  (`attest-native/src/queue.ts`). The iOS `Attestor` serializes `signRequest`
  calls. This orders signing, not delivery.

## Consequences

- Parallel `attestFetch` calls from one device run in order, one by one. Each
  needs its own nonce.
- An app that calls `signRequest` itself must serialize each complete
  sign-and-send operation, as `attestFetch` does. If it does not, a later
  counter can arrive first, and the server answers `COUNTER_REGRESSED`.
- A late request with an old counter is denied, as the rule requires.
