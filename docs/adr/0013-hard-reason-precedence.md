# Hard reason precedence

## Status

Accepted

## Context

Policy actions such as `step-up` suit weak devices. They do not suit a failed
proof, such as a replayed nonce or a bad signature. Before 1.0 a policy could
turn a failed proof into a step-up. Source: K5, S6.

## Decision

`REASON_CLASS` in `@attest-toolkit/core/src/policy.ts` is a
`Record<ReasonCode, "hard" | "soft" | "unverified">`.

| Class | Codes |
|---|---|
| hard | `NONCE_UNKNOWN`, `NONCE_REUSED`, `NONCE_EXPIRED`, `HASH_MISMATCH`, `SIGNATURE_INVALID`, `COUNTER_REGRESSED`, `KEY_UNKNOWN`, `TOKEN_EXPIRED`, `ENVIRONMENT_MISMATCH` |
| soft | `APP_UNRECOGNIZED`, `DEVICE_INTEGRITY_LOW` |
| unverified | `UNSUPPORTED_DEVICE` |

`evaluatePolicy` returns `deny` when any reason is hard, before it reads
`onUnverified` or `onFail` (ADR 0007).

## Consequences

- A new `ReasonCode` needs a class, or the build fails.
- A host cannot soften a hard reason. `onFail` acts only on trusted verdicts
  that miss a requirement; untrusted verdicts other than `device: "unverified"` deny whatever their
  reasons (hard reasons deny first); unverified ones get `onUnverified` (O-I3).
- Adding a code, or moving a code between classes, changes `Verdict`
  behavior. It needs a major release.
