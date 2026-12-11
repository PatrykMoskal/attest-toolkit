# Threat model

## What attestation proves

- The request was issued by your **official app binary** (or a recognized variant per store policy).
- The device reports a **Play Integrity / App Attest** integrity level at the time of the token or assertion.
- The attestation material is **bound to this HTTP request** via the hashing spec in [hashing-spec.md](./hashing-spec.md).

## What attestation does not prove

- **User identity** — pair with authentication and session binding.
- **Root/jailbreak heuristics** on the client — excluded from v1 (bypassable, not attestation).
- **Fraud-free behavior** — use rate limits, device graphs, and backend risk engines.

## Server responsibilities

- Issue **single-use nonces** with TTL and atomic consumption.
- Verify **raw request bytes** before body parsers mutate them.
- Enforce **policy** (`allow` / `step-up` / `deny`) on the unified `Verdict`.
- Store App Attest **public keys and counters**; reject counter regression.
- Never enable `mock` mode or development Apple/Play environments in production.

## Unverified floor

A client can always omit its proof, either with no `X-Attest-Platform` header or with `unverified`, and so receive `onUnverified`. The effective floor for an attacker is therefore `onUnverified`, not deny. On routes where proof is required, use `onUnverified("deny")`.

## Decode quota

Each Android request that passes the token-shape check costs one Google `decodeIntegrityToken` call, and Google's default quota is limited per day. An attacker with nonces can spend it. Set `rateLimits.verifyPerIpPerMinute` to cap decode calls per client IP. Tokens with characters outside `A-Za-z0-9_.-`, or longer than 16384 characters, are rejected before any decode call.

## Client responsibilities

- Call `attest()` once per install (rate-limited by Apple).
- Serialize signing per device (App Attest counter monotonicity).
- Pass the **exact body bytes** sent on the wire into `signRequest`.

## Known limits

See SPEC.md section 13 (quotas, attest-once, combine with auth).