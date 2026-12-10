# Unverified path

## Status

Accepted

## Context

Simulators and devices without Play services cannot produce a proof. The
server must tell "no proof was possible" from "the proof failed". Source:
SPEC.md section 9 (D8), K6.

## Decision

- A device that cannot prove sends `X-Attest-Platform: unverified`. The
  verdict has `device: "unverified"` and reason `UNSUPPORTED_DEVICE`
  (class `unverified`).
- `onUnverified` decides the result. A hard reason still denies (ADR 0007).
- The routing rules are in ADR 0016.
- On the client, `isSupported()` returns `false` and `attest()` does nothing.

## Consequences

- A fail-closed policy (`onUnverified("deny")`) locks out devices without Play
  services. The host must accept this or choose `step-up`.
- The marker is not a proof. A client can always send it, so the policy must
  not trust it.
