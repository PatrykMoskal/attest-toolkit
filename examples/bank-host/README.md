# bank-host

Minimal React Native **host app** for `@attest-toolkit/native` and the fake-bank demo UI.

## Prerequisites

- `pnpm install` at the monorepo root (`attest-toolkit`)
- `pnpm run demo:server` (mock mode, port **3001**)
- Xcode (iOS) or Android SDK (emulator)

## Run

```bash
# Terminal 1 — API
cd ../.. && pnpm run demo:server
# Port busy? pnpm run stop:demo

# Terminal 2 — Metro
pnpm --filter bank-host start

# Terminal 3 — device
pnpm run demo:setup    # once after pnpm install: patches hermes podspec and missing Simulator.app handling
pnpm run demo:ios      # from repo root
# or
pnpm --filter bank-host ios
pnpm run demo:android
```

By default the app uses **mock** attestation and talks to:

- iOS Simulator: `http://localhost:3001`
- Android emulator: `http://10.0.2.2:3001`


## Native linking

`@attest-toolkit/native` autolinks via CocoaPods (iOS) and Gradle (Android). After changing native code:

```bash
cd ios && pod install   # CocoaPods 1.15+ recommended for RN 0.76
```

If Hermes pod fails on an older CocoaPods, upgrade: `gem install cocoapods` or use the Gemfile in `ios/`.

## Configuration (`.env`)

Copy `.env.example` to `.env` (git-ignored). The keys:

- `BANK_API_URL`: server URL. Default `http://localhost:3001` (iOS) or `http://10.0.2.2:3001` (Android emulator).
- `ATTEST_MODE`: `mock` (default) or `real`. Any other value throws at start.

In mock mode, a development build shows a **Mock verdict** button. Each press selects the next verdict. Press **Setup attest** to apply it, then **Send transfer**:

| Mock verdict | Transfer |
|---|---|
| `trusted` | HTTP 200 |
| `unrecognized-app` | HTTP 428 (step-up) |
| `untrusted` | HTTP 403 (deny) |
| `key-unknown` | HTTP 401, after one automatic re-attest |

- `ANDROID_CLOUD_PROJECT_NUMBER`: Google Cloud project number for real Android mode. Default `0`.

`react-native-dotenv` reads the file at bundle time. After a change, restart Metro with `pnpm --filter bank-host start --reset-cache`.

In **real** mode, `BANK_API_URL` is required on a physical device (the Android emulator default `10.0.2.2` is not used). If it is missing from the bundle, the app fails at startup with a clear error.

## Bundle ID and App Attest

The iOS bundle ID is `com.bankhost`, from the Xcode build setting `BANK_HOST_BUNDLE_ID`. The Android package is also `com.bankhost` by default; see "Physical device builds" to change it. To use your own ID, edit the build setting, or run:

```bash
xcodebuild -workspace ios/BankHost.xcworkspace -scheme BankHost BANK_HOST_BUNDLE_ID=<your.bundle.id> ...
```

The server `APPLE_APP_ID` must be `<TEAM_ID>.<bundle id>`.

App Attest needs the "App Attest" capability. `ios/BankHost/BankHost.entitlements` (Debug) sets `com.apple.developer.devicecheck.appattest-environment` to `development`. `BankHostRelease.entitlements` (Release) sets it to `production`. Real attestation needs a physical device and your own signing team. The simulator only works in mock mode.

## Error handling

`src/attestErrors.ts` maps every `AttestError` code to one action: retry, reset the key and retry, send unverified, fix config, or stop. `App.tsx` shows the use.

## Physical device builds

The phone and the server must be on the same LAN. Find the LAN IP of the computer that runs bank-server, and set `BANK_API_URL=http://<LAN IP>:3001` in `.env`.

**iOS** (iOS 15.1 or later; full procedure in [`docs/device-runs/ios-device-run.md`](../../docs/device-runs/ios-device-run.md)):

1. Register the App ID with the App Attest capability, and select your signing team for target BankHost in Xcode. From the command line, pass `DEVELOPMENT_TEAM=<team id>` and, for your own ID, `BANK_HOST_BUNDLE_ID=<bundle id>`.
2. Run the Debug build on the phone:

   ```bash
   pnpm exec react-native run-ios --udid <UDID> \
     --extra-params "DEVELOPMENT_TEAM=<team id> BANK_HOST_BUNDLE_ID=<bundle id> -allowProvisioningUpdates"
   ```

3. On first launch, allow the Local Network prompt. If you deny it, every request fails. If the app cannot reach the IP address but Safari can, use `http://<Mac name>.local:3001`.

**Android, debug build:** install it with `adb` (`pnpm run demo:android` with the phone connected). This build gets an app verdict that is not genuine (see the run sheet).

**Android, Play build:** a Play-installed build is the only way to get a genuine app verdict.

1. Put the upload key in `~/.gradle/gradle.properties`: `BANKHOST_UPLOAD_STORE_FILE`, `BANKHOST_UPLOAD_STORE_PASSWORD`, `BANKHOST_UPLOAD_KEY_ALIAS` and `BANKHOST_UPLOAD_KEY_PASSWORD`. Give the store file as an absolute path; a relative path resolves against `android/app`. Without all four values, release builds use the debug key, and Play rejects them.
2. If you do not own `com.bankhost` on Play, pass `-PbankHostApplicationId=<package>`. The server `ANDROID_PACKAGE` must be the same value.
3. Release builds block cleartext HTTP. Put the server behind an HTTPS tunnel, set `BANK_API_URL` to the tunnel URL, and start the server with `TRUST_PROXY=1`.
4. Build with `cd android && ./gradlew :app:bundleRelease -PbankHostVersionCode=<n>`, and upload the bundle to an internal testing track. Each upload needs a higher `<n>` than the last one.

## Milestone 5 run sheet (real mode, R3 policy)

Run on a physical device with `ATTEST_MODE=real`. Start the server with `APPLE_APP_ID` (iOS) and `ANDROID_PACKAGE`, `GCP_PROJECT_NUMBER` and `GOOGLE_APPLICATION_CREDENTIALS_JSON` (Android); see `examples/bank-server/.env.example`.

**Preflight**

1. Copy `docs/device-runs/TEMPLATE.md` to `docs/device-runs/<date>-<device>.md`.
2. Create the record directory: `mkdir -p <dir> && chmod 700 <dir>` (bank-server does not create it).
3. Start bank-server with `NODE_ENV=development`, `ATTEST_MODE=real` and `ATTEST_RECORD_DIR=<dir>`. The Wire check route and recording exist only in development.
4. Open `http://<LAN IP>:3001/health` in the device browser. Expect `{"ok":true}`.

Preconditions that change the Setup attest or Send transfer row:

- **iOS:** a `__DEV__` Xcode build attests in the App Attest development environment. Run the server with `NODE_ENV=development` and `ATTEST_MODE=real`. Otherwise the server refuses the registration (403 `ENVIRONMENT_MISMATCH`), and Setup attest fails with `E_ATTEST_REJECTED`.
- **Android:** a sideloaded (adb) debug build gets an app verdict that is not genuine (`UNRECOGNIZED_VERSION` → soft reason `APP_UNRECOGNIZED`). Default R3 policy requires `app: "genuine"`, so Send transfer gives **428** `attest_step_up`. With the development-only server switch `DEMO_ALLOW_SIDELOAD=1` (see `examples/bank-server/README.md`), policy drops the app requirement and startup shows `app=any`; Send transfer on a strong device then gives **200**. Play-installed builds still get **200** without the switch. The Tamper, Replay and Send unverified buttons show only in dev builds (`__DEV__`). Each shows the HTTP status and body in the panels. Press the buttons in this order.

| Button | iOS | Android |
|---|---|---|
| Setup attest | Log: "Configured ... and attested." The device key registers (`POST /attest` gives 204). | Log: "Configured ... and attested." The token provider warms up. |
| Wire check | Log: `Wire check OK (2/2)`. HTTP 404 on both cases means the server is not in development mode. Any other failure: stop (later rows would fail with `HASH_MISMATCH` or `SIGNATURE_INVALID`). | Same. Run on the sideloaded debug build, not the Play build. |
| Send transfer | 200, `{"status":"ok","amount":10}`. Policy: allow. | Play-installed build: 200, `{"status":"ok","amount":10}`, policy allow. Sideloaded debug: 428, `attest_step_up`, policy step-up. Sideloaded debug with server `DEMO_ALLOW_SIDELOAD=1`: 200, `{"status":"ok","amount":10}`, policy allow (soft `APP_UNRECOGNIZED` may remain). |
| Tamper body | 403, `attest_denied`, `["SIGNATURE_INVALID"]`. Policy: deny. App Attest signs the request hash, so a changed body fails the signature. | 403, `attest_denied`, `["HASH_MISMATCH"]`. Policy: deny. |
| Replay request | The first send is 200. The second is 403, `attest_denied`, `["NONCE_REUSED"]`. Policy: deny. | First send: as Send transfer (200 on Play or on sideload with `DEMO_ALLOW_SIDELOAD=1`; 428 on sideload without the switch). The second is 403, `attest_denied`, `["NONCE_REUSED"]`. Policy: deny. |
| Send unverified | 428, `attest_step_up`. Policy: step-up. | 428, `attest_step_up`. Policy: step-up. |
| Server forgets the key | Restart bank-server with the memory store, then press Send transfer. The app log shows `Transfer HTTP 200` and the body panel shows pretty-printed JSON with status ok and amount 10. With `ATTEST_RECORD_DIR` set, recovery writes a new `ios-attestation-*.json` and then an `ios-assertion-*.json`. A transfer that skips re-attest (an ordinary Send transfer while the key is still registered) writes only an `ios-assertion-*.json`. | not applicable |
| Reinstall | Delete the app, reinstall, press Setup attest. Log: "Configured ... and attested." Send transfer shows `Transfer HTTP 200`. | not applicable |

The `error` field is the same on both platforms; only the reason codes differ. A hard reason (a failed proof) always denies, even when `onFail` is `step-up`.

**Play build:** if Send transfer gives 403 `HASH_MISMATCH` on the Play build only, check that the tunnel keeps the request path unchanged and that the server runs with `TRUST_PROXY=1`. The Wire check is not in release builds.

**Redis variant:** repeat Setup attest, Send transfer and Replay with `REDIS_URL` set. Expect the same results as with the memory store.

**Fixtures:** move recorded files to `test-vectors/devices/` only after the personal-data review in the run record. Android fixtures pin verdict mapping and token freshness only, not the request-hash binding.
