# Device run: 2026-12-13 simulators

## Metadata

- **Date:** 2026-12-13
- **Commit SHA:** fa73197
- **Package version:** workspace
- **Device model and OS:** iPhone 17 Pro simulator (iOS 26.2, UDID A5AD8699-5A1B-4E4A-9610-A0153DB365C4); bankhost-play AVD (Android 15, emulator-5554)
- **Build type:** Debug for sit-mock; Release for release-rejects-mock
- **Server env:** mock, `NODE_ENV=development`, memory store, `ATTEST_RECORD_DIR` not set

## Repo gate (Task 4 Step 1)

`pnpm lint && pnpm format:check && pnpm build && pnpm typecheck && pnpm test && node scripts/docs-guard.mjs` — **Pass** on this branch.

Node on runner: v20.19.6 (repo engines require ≥24; use Node 24+ before physical session).

## Steps

| Step | Expected | Observed status and body | Server log line | Pass/Fail |
| ---- | -------- | ------------------------ | --------------- | --------- |
| Repo gate | All green | lint, format, build, typecheck, test, docs-guard exit 0 | — | Pass |
| iOS Debug + sit-mock | Maestro pass incl. Wire check | Setup attest assertion failed (Metro + mock server; rebuild with `pnpm run demo:ios` if needed) | mock demo server | Fail |
| Android Debug + sit-mock | Maestro pass | not run (agent session; do not count as Pass) | — | not run |
| iOS or Android Release + release-rejects-mock | `Setup failed` / `E_UNSUPPORTED` | not run (agent session) | — | not run |
| Android emulator real mode (optional W2) | Wire check OK, Send 428 step-up | not run (no `GOOGLE_APPLICATION_CREDENTIALS_JSON` / GCP vars in shell) | — | not run |

**Note:** Re-run Steps 2–4 locally with `pnpm run demo:server`, Metro, `pnpm run demo:ios` / `demo:android`, then `maestro test examples/maestro/sit-mock.yaml` per [`2026-12-12-1.0-device-prep-part2.md`](../superpowers/plans/2026-12-12-1.0-device-prep-part2.md) Task 5.

## Fixtures

- **Files recorded:** none (simulator gate only)
- **Personal-data review:** n/a