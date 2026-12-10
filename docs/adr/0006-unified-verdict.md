# Unified verdict

## Status

Accepted

## Context

Host code should not branch on the platform. Apple and Google return different
payloads. Source: SPEC.md section 9 (D6), K4, K5.

## Decision

Both verifiers return one `Verdict` (SPEC.md section 7.5):

- `trusted`: the proof is valid and bound to this request. Device level and
  app level do not change it (K4).
- `platform`, `app`, `device`, `risk`, `reasons: ReasonCode[]`, `keyId?`.
- `raw`: the untouched platform payload, for audits.

`REASON_CLASS: Record<ReasonCode, "hard" | "soft" | "unverified">` in
`attest-core` classifies each code. A new code without a class is a compile
error (ADR 0013).

## Consequences

- A host reads `req.attest` and does not need platform code.
- Platform detail is in `raw` only. Its shape follows the platform and can
  change with it.
- The `Verdict` shape changes only in a major release.
- The server never sends the verdict to the client, unless `debug: true` is
  set (ADR 0014).
