# ESM only

## Status

Accepted

## Context

A dual CJS and ESM build doubles the surface and risks two copies of one
package in one process. Source: K14.

## Decision

- Each package has `"type": "module"` and ships ESM only.
- The server packages export `types` and `import` conditions only.
- The root `package.json` sets `engines.node` to `>=24.0.0`.
- `@attest-toolkit/native` exports `types` and `default`, for Metro.

## Consequences

- A host on Node below 24 cannot `require()` the packages. It must use
  `import`.
- No CJS build exists. Because the exports have no `default` condition,
  `require()` fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`, also on Node 24.
  Adding the `default` condition and per-package `engines` is packaging work
  for C2.
- A second copy of `@attest-toolkit/core` can exist in one tree. `AttestDependencyError.is`
  handles this (ADR 0020).
