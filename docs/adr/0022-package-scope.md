# Package scope

## Status

Accepted, 2026-12-11.

## Context

The seven packages were unscoped names. Nothing on npm reserved them, so another publisher could take a name first. The first publish also needs a scope the owner controls, and trusted publishing is set per package. Source: K15, O1.

## Decision

- All packages publish under the `@attest-toolkit/*` scope: `core`, `apple`, `google`, `middleware-express`, `store-memory`, `store-redis` and `native`.
- The npm org `attest-toolkit` owns the scope.
- Imports, docs and examples use the scoped names only.

## Consequences

- The owner must keep the npm org. Releasing steps are in [RELEASING.md](../../RELEASING.md).
- A rename is a breaking change for every integrator, so the scope is part of the 1.0 contract.
- Provenance and trusted publishers attach to the scoped package pages.
