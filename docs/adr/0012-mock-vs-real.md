# Mock vs real

## Status

Accepted

## Context

Simulators cannot produce real proofs, so development and SIT need a mock.
Mock must never run in production. Source: SPEC.md section 9 (D12), K13.

## Decision

- `mode: "mock"` takes the verdict from `X-Attest-Mock-Verdict`. It needs
  `ATTEST_ALLOW_MOCK=1` and `NODE_ENV` in `development`, `test` or `sit`
  (case-insensitive allow-list).
- The guardrail in `@attest-toolkit/core/src/config.ts` runs in `createAttestRouter`,
  `attest()` and `attestMiddleware()`. It fails startup when mock is on,
  `apple.allowDevelopmentEnvironment` is true, `allowedValidationCategories`
  includes 3, or `debug` is true, and `NODE_ENV` is not on the allow-list. An
  unset `NODE_ENV` counts as production.
- On the client, the mock branch exists only in debug builds (`#if DEBUG`,
  `FLAG_DEBUGGABLE`). Mock in another build rejects `E_UNSUPPORTED`.
- `configure({ mockVerdict })` selects the verdict that the client sends. JS only
  replaces the mock header that the native module returned, so the native debug
  check still decides. `mockVerdict` with `mode: "real"` rejects `E_NOT_CONFIGURED`.
- Environments are in SPEC.md section 8.

## Consequences

- A host sets `NODE_ENV` and `mode` with care. The server refuses to start
  on a wrong combination.
- There are two code paths. Only UAT with real builds proves the real path.
- A mock server accepts any verdict a client sends. Never expose it.
