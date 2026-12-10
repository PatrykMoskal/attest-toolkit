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
- `raw`: platform detail. On success, Apple's `raw` is `{ environment }` and
  Google's `raw` is the decoded payload. It can be `null` on failure.

`REASON_CLASS: Record<ReasonCode, "hard" | "soft" | "unverified">` in
`@attest-toolkit/core` classifies each code. A new code without a class is a compile
error (ADR 0013).

## Consequences

- A host reads `req.attest` and does not need platform code.
- `raw` is not the full platform payload. Its shape follows the platform and
  can change with it.
- The `Verdict` shape changes only in a major release.
- The server never sends the verdict to the client, unless `debug: true` is
  set (ADR 0014).
