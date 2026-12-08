# Declarative policy

## Status

Accepted

## Context

See SPEC.md section 9.

## Decision

require().onUnverified().onFail() maps to allow/step-up/deny. Proof failures (the hard set) always deny; `onFail` covers only integrity-level failures.

## Consequences

Documented in SPEC tradeoff table.
