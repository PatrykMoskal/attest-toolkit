# Device run: 2026-12-12 simulators

## Metadata

- **Date:** 2026-12-12
- **Commit SHA:** e313974 (plus Task 5 uncommitted work; run record filled after Task 5 commits)
- **Package version:** workspace
- **Device model and OS:** iPhone 17 Pro simulator (iOS 26.2, UDID A5AD8699-5A1B-4E4A-9610-A0153DB365C4); bankhost-play AVD (Android 15, emulator-5554)
- **Build type:** Debug for sit-mock; Release for release-rejects-mock
- **Server env:** mock, `NODE_ENV=development`, memory store, `ATTEST_RECORD_DIR` not set

## Steps

| Step | Expected | Observed status and body | Server log line | Pass/Fail |
| ---- | -------- | ------------------------ | --------------- | --------- |
| AVD `bankhost-play` created and booted | `adb devices` lists `emulator-5554 device` | emulator-5554 device | — | Pass |
| Prod server Wire check (Review focus 5) | `Wire check FAILED:` per case, HTTP 404, no hang | `Wire check FAILED: binary: HTTP 404; text: HTTP 404` (mock app, prod server) | No `/debug/wire` route in production | Pass |
| iOS Debug + sit-mock | All Maestro steps including `Wire check OK (2/2)` | Maestro sit-mock.yaml completed on iPhone 17 Pro | Demo server mock mode | Pass |
| Android Debug + sit-mock | Maestro pass | Maestro sit-mock.yaml completed on emulator-5554 | Demo server mock mode | Pass |
| iOS Release + release-rejects-mock | `Setup failed` with `E_UNSUPPORTED` | Maestro assert passed after setup logs `[E_UNSUPPORTED]` | — | Pass |
| Android Release + release-rejects-mock | Same | Maestro assert passed | — | Pass |
| Android emulator real mode (optional W2) | Wire check OK, Send 428 step-up | not run (no `GOOGLE_APPLICATION_CREDENTIALS_JSON` / GCP vars in shell) | — | not run |

## Fixtures

- **Files recorded:** none (simulator gate only)
- **Personal-data review:** n/a