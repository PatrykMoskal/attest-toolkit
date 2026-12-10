# ESM only

## Status

Accepted

## Context

A dual CJS and ESM build doubles the surface and risks two copies of one
package in one process. Node 24 can load ESM with `require(esm)`. Source: K14.

## Decision

- Each package has `"type": "module"` and ships ESM only.
- The server packages export `types` and `import` conditions. Node 24
  `require(esm)` loads them.
- The root `package.json` sets `engines.node` to `>=24.0.0`.
- `attest-native` exports `types` and `default`, for Metro.

## Consequences

- A host on Node below 24 cannot `require()` the packages. It must use
  `import`.
- No CJS build exists. A CJS host on Node 24 uses `require(esm)`.
- A second copy of `attest-core` can exist in one tree. `AttestDependencyError.is`
  handles this (ADR 0020).
