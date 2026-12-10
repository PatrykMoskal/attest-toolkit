# KEY_UNKNOWN re-attest

## Status

Accepted

## Context

The server can lose a key record, or the app can lose its local key. The user
should not see an error. A forced re-attest can be abused, so it needs limits.
Source: SPEC.md section 9 (D9), K1, K11.

## Decision

- The server answers `reasons` with `KEY_UNKNOWN` as 401 `attest_key_unknown`,
  for any policy (ADR 0014).
- `attestFetch` sees `error === "attest_key_unknown"`, calls `resetKey()`,
  runs `attest()` once and retries the request once.
- An iOS `signRequest` with no stored key rejects `E_KEY_INVALID`. `attestFetch`
  recovers once in the same way. A direct `signRequest` caller gets the error
  with no recovery: it must reset the key, attest and retry.
- `POST /attest` never overwrites a key. A repeated `keyId` gives 409
  `key_exists` (K11).
- `POST /attest` has rate limits: `registerPerIpPerMinute` (30) and
  `registerPerKeyIdPerHour` (10).

## Consequences

- The app does not see the recovery. A second failure reaches the app.
- A host with a per-account abuse limit must add it. The built-in limits
  key on IP and `keyId` only.
- A retry sends the request twice. A non-idempotent route needs its own
  protection.
