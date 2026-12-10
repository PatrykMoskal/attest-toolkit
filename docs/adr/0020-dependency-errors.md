# Dependency errors

## Status

Accepted

## Context

A verifier hook can fail because Apple, Google or the network is down. Before
1.0 the verifiers mapped every hook error to `SIGNATURE_INVALID`. A user then
got a 403 for a problem on the server side. Source: R8, S7.

## Decision

- `@attest-toolkit/core` exports `class AttestDependencyError extends Error`, with
  `(message, { cause? })`.
- `AttestDependencyError.is(e)` checks a `Symbol.for("attest-toolkit.AttestDependencyError")`
  brand, not `instanceof`. An error from a second copy of `@attest-toolkit/core` still
  counts.
- A hook throws it for a network, timeout or quota failure.
  `verifyIosAttestation`, `verifyIosAssertion` and `verifyAndroidToken`
  rethrow it.
- The middleware answers 503 `attest_unavailable` and calls
  `onError(err, { cause: "dependency_failed" })`.
- Any other hook error gives `SIGNATURE_INVALID` and cause `proof_rejected`.
  There are two exceptions. An iOS attestation hook error "development
  environment is not allowed" or "validation category is not allowed" gives
  `ENVIRONMENT_MISMATCH` (403) and no `onError`. A Google response with no payload is a plain `Error`, so it gives
  `SIGNATURE_INVALID`, not 503.
- `createGoogleApiDecodeHooks` throws it for a Google failure that is not a
  bad token (SPEC.md section 7.11).

## Consequences

- A custom hook must throw `AttestDependencyError` for an outage. A plain
  error denies the user.
- A client can retry on 503. It cannot retry on 403.
