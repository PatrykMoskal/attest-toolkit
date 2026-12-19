# Device run: 2026-12-15 simulators

## Metadata

- **Date:** 2026-12-15
- **Commit SHA:** e6e4a34
- **Package version:** workspace
- **Device model and OS:** iPhone 17 Pro simulator (iOS 26.2, UDID A5AD8699-5A1B-4E4A-9610-A0153DB365C4); bankhost-play AVD (Android 15, emulator-5554)
- **Build type:** Debug for sit-mock
- **Server env:** mock, `NODE_ENV=development`, memory store, `ATTEST_RECORD_DIR` not set
- **Node:** v24.11.1

The demo server was a process already running on port 3001 (started on 2026-12-13 from `pnpm run demo:server`). Its server code matches this commit except for the startup log line. It answered `/health` with `{"ok":true}` and served `/debug/wire`, so it ran in development mode.

## Steps

| Step | Expected | Observed status and body | Server log line | Pass/Fail |
| ---- | -------- | ------------------------ | --------------- | --------- |
| Repo gate on Node 24 | All green | lint, format, build, typecheck, test, test:scripts, docs-guard, changeset status exit 0 | — | Pass |
| Android Debug + sit-mock | Maestro pass incl. Wire check | All 8 Maestro steps completed on emulator-5554, including `Wire check OK (2/2)` and `Transfer HTTP 200` | mock demo server | Pass |
| iOS Debug + sit-mock (retry of the 2026-12-13 Fail) | Maestro pass incl. Wire check | Clean `pnpm run demo:ios`, then all 8 Maestro steps completed on iPhone 17 Pro | mock demo server | Pass |
| Preflight with no `.env` | `preflight: failed`, fixed messages only | Exit 1. Key names and fixed text only; no paths and no values | — | Pass |
| iOS or Android Release + release-rejects-mock | `Setup failed` / `E_UNSUPPORTED` | not run (not in scope of this re-gate; last Pass on 2026-12-12) | — | not run |
| Android emulator real mode (optional W2) | Wire check OK, Send 428 step-up | not run (no Google Cloud credentials yet) | — | not run |

**Note:** The 2026-12-13 iOS Fail does not reproduce. Package code did not change between the 2026-12-12 Pass (971f60e) and this run. Example code did change (`examples/bank-host/src/wireCheck.ts`, and bank-server `app.ts`, `index.ts` and `recording.ts`). The cause of the 2026-12-13 Fail was not determined.

## Fixtures

- **Files recorded:** none (simulator gate only)
- **Personal-data review:** n/a
