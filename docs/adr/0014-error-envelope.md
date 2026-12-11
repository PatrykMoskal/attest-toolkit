# Error envelope

## Status

Accepted

## Context

Clients need one body shape to read errors. Before 1.0 some responses carried
the verdict, which tells an attacker why a proof failed. Source: K1, S7.

## Decision

Every non-2xx attest response is `{ "error": string, "reasons": ReasonCode[] }`.

| Condition | Status | `error` |
|---|---|---|
| `deny` | 403 | `attest_denied` |
| `step-up` | 428 | `attest_step_up` |
| `reasons` has `KEY_UNKNOWN` | 401 | `attest_key_unknown` |
| Store or dependency failure | 503 | `attest_unavailable` |
| Body over the limit | 413 | `payload_too_large` |
| Bad request | 400 | `invalid_request` |

SPEC.md section 7.4 has the full table, with 408, 409, 415, 429 and 501.

- On `POST /attest`, only invalid JSON (400) and an oversize body (413) use
  the envelope. Other parser errors, such as an unsupported `Content-Encoding`
  or charset (415), go to the host's Express error handler.
- The body has no `verdict` and no `raw`, unless `debug: true` is set. The
  production guardrail rejects `debug: true` (ADR 0012).
- `onVerdict` and `onError` callbacks are optional. They never change a
  response, and their errors are swallowed.

## Consequences

- A client reads `error` for control flow. `attestFetch` uses
  `attest_key_unknown` (ADR 0009).
- Support staff cannot see the cause in a response. A host must log it with
  `onVerdict` and `onError`.
