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
`onError(err, { stage: "verify", cause: "verifier_not_configured" })`. The
report fires once per `deps` object for each platform slot (`ios`, `android`,
`other`). In `mode: "mock"`, an `ios` or `android` request with
`X-Attest-Mock-Verdict` is evaluated without a configured verifier
(SPEC.md section 7.3). A request with no platform is still unverified.

## Consequences

- A host that configures only `apple` sees Android traffic as unverified. The
  `onError` call tells it so.
- An attacker can send `unverified` on purpose. With `onUnverified("allow")`
  the route has no protection.
- A proof for a configured platform whose body was already consumed gives
  `HASH_MISMATCH`, not unverified.
