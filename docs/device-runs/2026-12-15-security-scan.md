# Security scan: 2026-12-15, PR #30 branch

- **Branch:** `feature/pre-physical-android-gate`
- **Commit:** 836696d
- **Tools:** `pnpm audit`, a pattern scan of the branch history, the redaction tests, and a manual review of `git diff origin/main...HEAD`. No dedicated scanner (gitleaks, semgrep) is installed.

## Result

No Critical or High finding is open in the code that this branch adds. One High advisory affected a production dependency of the published packages (zod). Request data could reach the affected code only in mock mode. It is fixed on 2026-12-18 (see below).

## 1. Dependency audit

`pnpm audit --prod`: 7 advisories (1 critical, 5 high, 1 moderate). `pnpm audit`: 43 advisories (5 critical, 7 high, 27 moderate, 4 low).

| Package | Severity | Where it comes from | Effect here | Action |
| ------- | -------- | ------------------- | ----------- | ------ |
| `zod` < 4.6.6 (installed 3.25.76) | High | Production dependency of core, apple, google, middleware-express, store-memory | The advisory (GHSA-mrhx-c7xc-m3w5) is about arrays **without** a length limit: zod records one issue per failing element. Request data reaches such an array in one place: in mock mode, `parseMockVerdict` (`packages/attest-middleware-express/src/verify.ts`) parses the `X-Attest-Mock-Verdict` header with `verdictSchema`, whose `reasons` array has no limit (`packages/attest-core/src/schemas.ts`). Mock mode cannot start in production, and Node's 16 KB header limit caps the input at a few thousand issues, far from memory exhaustion. In real mode, request bodies reach zod only through `iosAttestBodySchema` (three strings, no arrays). Config schemas parse operator config, not request data. | Fixed on 2026-12-18. Core now uses zod 4.6.7. The zod fix applies only to arrays with a length limit, so `verdictSchema.reasons` now has `.max()` equal to the number of reason codes. A test sends 100 000 bad reasons and expects one issue. |
| `cross-spawn` < 7.1.1 | Critical, High | React Native and Metro tooling (`examples/bank-host`, `packages/attest-native` dev tooling) | Windows-only command injection in a build tool. Not in any published runtime path. | Note. Update with the next React Native tooling bump. |
| `image-size` <= 2.0.2 | High | Metro (React Native tooling) | Denial of service when parsing hostile images at build time. | Note. |
| `glob` <= 14.0.5 | Moderate | React Native tooling | Build time only. | Note. |
| `vitest` 2, `tinypool`, `vite` | Critical, High | Dev dependencies (test runner) | The vitest UI server is never started. CI runs `vitest run` only. | Note. Plan a vitest 3 upgrade as a separate chore. |

## 2. Secret scan

- No `.env` file is tracked by git.
- The branch history (`git log -p origin/main..HEAD`) has no private key, Google API key, GitHub token or npm token. The matches are fake test fixtures only (`x@y.iam.gserviceaccount.com` and the word `private_key` in `scripts/preflight-android-device.test.mjs`), plus the scan command in the plan file.

## 3. Output redaction

- `pnpm test:scripts` (28 tests) and `pnpm --filter bank-server test` (27 tests) pass. They include tests that preflight never prints the credentials JSON, the `--env` path, `ATTEST_RECORD_DIR`, the health URL or exception text. A further test checks that the bank-server startup line never contains the record path.
- Every `console.*` call in `scripts/preflight-android-device.mjs` and `examples/bank-server/src/` prints fixed text, key names, an HTTP status, or the trust-proxy setting. Two calls predate this branch: `index.ts` prints startup config errors, which are fixed messages from the code, and it prints listen errors other than `EADDRINUSE`. Neither carries a secret.

## 4. Review of the branch diff

| Class | Finding | Severity |
| ----- | ------- | -------- |
| Secrets in output or files | None. Preflight output is key names and fixed text only. | — |
| Unsafe file writes | None added. The recorder still writes with `flag: "wx"` and mode `0o600`. Preflight now requires an absolute, writable directory. | — |
| Dev-only routes | Unchanged. `/debug/wire` and recording stay behind `isDevEnvironment`. | — |
| Trust proxy | Preflight requires `TRUST_PROXY=1`. The startup line shows the effective value, so the operator can confirm it on the server behind the tunnel. | — |
| Command injection | None. `ensure-bank-deps.mjs` calls `spawnSync` with fixed arguments (shell only on Windows). Preflight spawns nothing. | — |
| Network | The preflight health check fetches only the URL the operator passes, with a 5 s timeout. | — |
