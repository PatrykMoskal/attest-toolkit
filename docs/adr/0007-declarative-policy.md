# Declarative policy

## Status

Accepted

## Context

Each route needs a decision (allow, step-up or deny) from the `Verdict`. Code
that reads the verdict by hand is easy to get wrong. A hard failure must never
become a step-up. Source: SPEC.md section 9 (D7), K2, K3, S6.

## Decision

- `require({ app, device }).onUnverified(action).onFail(action)` builds a
  policy. `attest()` accepts a `PolicyBuilder` or a `PolicyConfig` and calls
  `.build()` itself (K3).
- `policyConfigSchema` (Zod) checks the policy when `attest()` is called. A bad
  policy throws at startup.
- `evaluatePolicy` applies this order:
  1. A hard reason always gives `deny`. `onUnverified` and `onFail` do not
     change this (S6).
  2. An unverified device gives `onUnverified`.
  3. `trusted: false`, or an unmet `requirements.app` or `requirements.device`,
     gives `onFail`.
  4. Otherwise the result is `allow`.
- `onFail` applies only to integrity-level (soft) failures.
- The middleware calls `next()` only for `allow`. Any other result is 403 or
  428 (K2).

## Consequences

- A host cannot step up a hard failure. A hard failure is always 403, except
  `KEY_UNKNOWN`, which answers 401 `attest_key_unknown` (ADR 0009).
- `requirements.trusted` does not exist (K4).
- The policy language is small: two requirements and two fallback actions.
