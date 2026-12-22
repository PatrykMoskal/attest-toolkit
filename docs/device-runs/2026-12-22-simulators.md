# Device run: 2026-12-22 simulators

## Metadata

- **Date:** 2026-12-22
- **Commit SHA:** `a00db3c` (apps built from it; later commits on the branch change only scripts and docs)
- **Package version:** `workspace`
- **Device model and OS:** iPhone 17 Pro simulator (iOS 26.5); Pixel 7 AVD with Google Play (Android 15)
- **Build type:** Debug and Release
- **Server env:** mock, `NODE_ENV=development`, memory store, `ATTEST_RECORD_DIR` not set
- **Node:** v24.11.1

## Steps

| Step | Expected | Observed status and body | Server log line | Pass/Fail |
| ---- | -------- | ------------------------ | --------------- | --------- |
| iOS Debug + sit-mock | Maestro pass incl. Wire check | All 8 Maestro steps completed, incl. `Wire check OK (2/2)` and `Transfer HTTP 200` | mock demo server | Pass |
| iOS Release + release-rejects-mock | `Setup failed` / `E_UNSUPPORTED` | All 3 Maestro steps completed | — | Pass |
| Android Debug, steps of sit-mock | Same texts as the Maestro flow | `and attested.`, `Wire check OK (2/2)`, `Transfer HTTP 200` | mock demo server | Pass (adb, see note) |
| Android Release, steps of release-rejects-mock | `Setup failed` / `E_UNSUPPORTED` | `Setup failed`, `E_UNSUPPORTED` | — | Pass (adb, see note) |
| Android with Maestro | Maestro pass | Maestro did not connect to the emulator, so no flow ran | — | not run |
| Unsigned build for the iPhone architecture (`generic/platform=iOS`) | Build succeeds | Debug and Release: `BUILD SUCCEEDED` | — | Pass |
| Android fixture test with a synthetic `android-token.json` | 4 pass, 0 skipped | 4 passed. The synthetic file was removed. | — | Pass |

**Note:** Maestro 1.38.1 reported "Device with id emulator-5556 is not connected", while `adb` worked normally. The cause was not determined. The same taps and text checks were run with `adb` and `uiautomator` instead.

## Fixtures

- **Files recorded:** none (simulator gate only)
- **Personal-data review:** n/a
