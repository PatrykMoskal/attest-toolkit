# ESM only

## Status

Accepted

## Context

A dual CJS and ESM build doubles the surface and risks two copies of one
package in one process. Source: K14.

## Decision

- Each package has `"type": "module"` and ships ESM only.
- The server packages export the `types`, `import` and `default` conditions, and set `engines.node` to `>=24`.
- The root `package.json` sets `engines.node` to `>=24.0.0`.
- `@attest-toolkit/native` exports `types` and `default`, for Metro.

## Consequences

- A host on Node below 24 cannot `require()` the packages. It must use
  `import`.
- No CJS build exists. Because the exports have a `default` condition,
  `require()` of the ESM build works on Node 24 (`require(esm)`). The pack
  smoke test (`scripts/pack-smoke.mjs`) checks this.
- A second copy of `@attest-toolkit/core` can exist in one tree. `AttestDependencyError.is`
  handles this (ADR 0020).
