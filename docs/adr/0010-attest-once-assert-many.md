# Attest once, assert many

## Status

Accepted

## Context

An attestation is expensive and Apple limits it. A per-request assertion is
cheap. Play Integrity has a slow first call. Source: SPEC.md section 9 (D10),
K16.

## Decision

- `attest()` registers once: on iOS it generates a key, attests it and sends
  `POST /attest`. On Android it prepares the token provider.
- `attest()` is idempotent. Concurrent calls share one in-flight promise
  (`inFlightAttest` in `@attest-toolkit/native`).
- Each request after that carries one assertion (iOS) or one integrity token
  (Android), signed with a fresh `assert` nonce. Two cases carry no proof: the
  unverified path (Android without Play services, ADR 0008) and mock mode.
- If the Android provider expires (`INTEGRITY_TOKEN_PROVIDER_INVALID`), the
  module prepares it again once and retries.
- The iOS key ID is in the Keychain. `resetKey()` deletes it.

## Consequences

- A host should call `attest()` at app start. Android pays the warm-up cost
  at launch.
- The client keeps state: the key ID and the provider. `resetKey()` clears it.
- See the [attest-native README](../../packages/attest-native/README.md) for
  the call order: `configure` then `attest` then requests.
