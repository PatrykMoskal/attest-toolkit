# Single config schema

## Status

Accepted, 2026-12-11.

## Context

Before 1.0 the server options were split. Google settings sat in `deps.googleConfig`, and the Apple development flag sat at the top level. The mock guardrail and the router each read a different shape, so a flag could be missed. Source: K12, K13.

## Decision

- `attestServerConfigSchema` (Zod, `@attest-toolkit/core/src/schemas.ts`) is the single source of the config shape and its defaults.
- Fields: `mode`, `nonceTtlSec` (integer, 10 to 600), `apple` (`teamId`, `bundleId` or `appIds`, `allowDevelopmentEnvironment`, `allowedValidationCategories`), `google` (`packageName`, `cloudProjectNumber`), `bodyLimitBytes`, `debug`, `trustProxy` and the optional `rateLimits`.
- `deps.googleConfig` and the top-level `allowDevelopmentEnvironment` do not exist.
- The mock guardrail (ADR 0012) reads the parsed config only.

## Consequences

- A new option is a schema change first. The router, the guardrail and the docs follow it.
- An unknown or invalid field fails at startup, not on the first request.
- A host that built the old shape must move its fields into `config`.
