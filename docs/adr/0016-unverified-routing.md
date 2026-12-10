# Unverified routing

## Status

Accepted

## Context

A request without a proof must reach a policy decision without a body read.
A host that forgot to configure a verifier must see it. Source: K6.

## Decision

The middleware gives an unverified verdict when `X-Attest-Platform` is:

- absent or `unverified`;
- an unknown platform;
- a platform without a configured verifier.

`onUnverified` decides the result (ADR 0007, ADR 0008). The middleware does
not capture the raw body for these requests, so downstream parsers still read
the stream.

For an unknown or unconfigured platform, the middleware also calls
`onError(err, { stage: "verify", cause: "verifier_not_configured" })` once per
process. In `mode: "mock"`, the mock header is read first
(SPEC.md section 7.3).

## Consequences

- A host that configures only `apple` sees Android traffic as unverified. The
  `onError` call tells it so.
- An attacker can send `unverified` on purpose. With `onUnverified("allow")`
  the route has no protection.
- A proof for a configured platform whose body was already consumed gives
  `HASH_MISMATCH`, not unverified.
