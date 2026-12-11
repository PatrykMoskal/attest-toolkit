# Nonce purpose and counter rule

## Status

Accepted

## Context

Two defects in the pre-1.0 store. A registration nonce could be used for a
request. And a strict expected-counter check gave false `COUNTER_REGRESSED`
for parallel requests from one device. Source: K9, K10, K11, R1.

## Decision

Store interface (`@attest-toolkit/core/src/types.ts`, SPEC.md section 7.6):

- `type NoncePurpose = "attest" | "assert"`.
- `putNonce(nonce, ttlSec, purpose)` and `consumeNonce(nonce, purpose)`. A
  purpose mismatch returns `"unknown"` and keeps the nonce.
- `GET /attest/challenge?purpose=attest` issues a registration nonce.
  `purpose` defaults to `assert`. Any other value gives 400.
- `advanceCounter(keyId, next): Promise<boolean>` sets `max(stored, next)`.
  It has no `expectedMax`. It returns `false` only when the key is missing.
- `saveKey(keyId, record)` stores `{ publicKey, counter, environment, validationCategory?, createdAt }`
  (K11). `environment` is `"development"` or `"production"`. `validationCategory`
  is the Apple value from attestation. `POST /attest` does not overwrite an
  existing keyId: the response is 409 `key_exists`. Assertion checks read
  `environment` from the record, not a default.
- The verifier checks `next > stored` on the counter it read. The single-use
  nonce blocks replay (ADR 0004).

## Amendment, 2026-12-11

K11 (the key record and the 409 `key_exists` rule) was added to this ADR; before this it appeared only in passing in ADR 0009.

## Consequences

- A custom `AttestStore` must implement both rules atomically. The shared
  store contract suite tests them.
- A nonce for `attest` cannot sign a request, and the reverse.
- Two assertions in flight can both pass. The counter stays at the higher
  value. A later assertion with a lower counter is denied.
