# Declarative policy

## Status

Accepted

## Context

See SPEC.md section 9.

## Decision

require().onUnverified().onFail() maps to allow/step-up/deny. Proof failures (the hard set, listed in SPEC.md section 7.7) always deny, overriding both `onUnverified` and `onFail`; `onFail` covers only integrity-level failures.

## Consequences

Documented in SPEC tradeoff table.
