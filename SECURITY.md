# Security policy

## Supported versions

Only the newest `1.0.0-rc` release gets security fixes.

## Report a vulnerability

Do not open a public issue. Use GitHub private vulnerability reporting: open the [Security tab](https://github.com/PatrykMoskal/attest-toolkit/security) and select **Report a vulnerability**.

Include the package and version, the server configuration without secrets, and the steps to reproduce the problem. Remove tokens, credentials and key IDs.

## In scope

- A request that passes without a valid proof when the policy requires one.
- A replay: a nonce that works more than once, or for another purpose.
- A bypass of the counter, request-hash or policy checks.
- Mock mode or a development Apple environment that is active in production.
- A secret or token in a response, an error message or a log line of the toolkit.

## Out of scope

- The limits in the [threat model](./docs/threat-model.md), for example a client that sends no proof to a route with `onUnverified("allow")`.
- Weaknesses in Apple App Attest or Google Play Integrity.
- The example apps in `examples/`, unless the cause is in a published package.
