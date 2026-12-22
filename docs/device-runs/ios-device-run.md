# iOS device run

One document for the first physical iPhone session: owner setup, Go/No-Go, session steps and fixture promotion. Expected results per button are in the iOS column of the [Milestone 5 run sheet](../../examples/bank-host/README.md#milestone-5-run-sheet-real-mode-r3-policy).

Real App Attest does not run on the simulator. Never write the Team ID, a device UDID or the LAN IP into a committed file.

## 1. Owner setup

- [ ] **Team:** an Apple Developer team that can enable the **App Attest** capability. Check [Apple's capability table](https://developer.apple.com/help/account/reference/supported-capabilities-ios) before you rely on a free account.
- [ ] **App ID:** registered under that team, with App Attest enabled. If `com.bankhost` is not available, use your own bundle ID and pass it in every command below.
- [ ] **Signing:** account added in Xcode (Settings, Accounts), and `security find-identity -v -p codesigning` lists an Apple Development identity.
- [ ] **iPhone:** iOS 15.1 or later, Developer Mode on, paired with this Mac, on the same LAN.
- [ ] **`examples/bank-server/.env`:** `ATTEST_MODE=real`, `NODE_ENV=development`, `APPLE_APP_ID=<TEAM_ID>.<bundle id>`, `APPLE_VALIDATION_CATEGORIES` empty, `ATTEST_RECORD_DIR` absolute (`mkdir -p <dir> && chmod 700 <dir>`).
- [ ] **`examples/bank-host/.env`:** `ATTEST_MODE=real`, `BANK_API_URL=http://<LAN IP>:3001`.

## 2. Go/No-Go

Run it on the commit that the run record cites. Only `docs/device-runs/` commits may follow that commit.

- [ ] The repo gate is green (Track C of [`android-pre-physical-gate.md`](./android-pre-physical-gate.md)).
- [ ] The newest `*-simulators.md` record is current: no package or example code changed after its commit.
- [ ] `pnpm run preflight:ios-device -- --bundle-id <bundle id>` prints `preflight: ok`.
- [ ] `pnpm run demo:server:real` starts, and the startup line shows `attest mode=real` and `recording=on`. Do not use `demo:server`: it is mock only.
- [ ] Safari on the iPhone shows `{"ok":true}` at `http://<LAN IP>:3001/health`.
- [ ] The signed Debug build is installed and opens:

```bash
pnpm run demo:setup && pnpm run demo:pod-install
pnpm --filter bank-host start --reset-cache   # second terminal
cd examples/bank-host
pnpm exec react-native run-ios --udid <UDID> \
  --extra-params "DEVELOPMENT_TEAM=<TEAM_ID> BANK_HOST_BUNDLE_ID=<bundle id> -allowProvisioningUpdates"
```

Allow the Local Network prompt. If the app cannot reach the server but Safari can, set `BANK_API_URL=http://<Mac name>.local:3001` and restart Metro with `--reset-cache`.

- [ ] [`TEMPLATE.md`](./TEMPLATE.md) is copied to `docs/device-runs/<date>-ios-<model>.md`, and its metadata is filled in.

## 3. Session

Record each step in the run record. Mark a step that you did not run as **not run**.

1. Move old `ios-*.json` files out of the top level of the record directory.
2. Press **Setup attest**, then **Wire check**.
3. Press **Send transfer** twice. The top level must now hold exactly one `ios-attestation-*.json` and two `ios-assertion-*.json`.
4. Move these three files to `<record-dir>/b6-ios/` **now**. Every later step records more files.
5. Press **Setup attest** again. No new `ios-attestation-*.json` may appear: a registered key is not registered twice.
6. Press **Tamper body**, **Replay request**, then **Send unverified**.
7. Do **Server forgets the key**, then **Reinstall**.
8. Optional in the first session, required before 1.0.0: the Redis variant.

The run sheet has no button for a lowered counter. The recorded fixture covers it: `fixtures.test.ts` replays the first assertion after the second and expects `COUNTER_REGRESSED`.

### If a step fails

| Result | Check |
| ------ | ----- |
| `E_ATTEST_REJECTED` on Setup attest | App Attest capability, `APPLE_APP_ID`, bundle ID of the build, server log |
| 403 `ENVIRONMENT_MISMATCH` | `NODE_ENV=development`, `APPLE_VALIDATION_CATEGORIES` empty or with `3` |
| `HASH_MISMATCH` or `SIGNATURE_INVALID` on Send transfer | Run **Wire check** again; stop if it fails |
| `E_NONCE_TIMEOUT` | Local Network permission, LAN address, server running |

## 4. Fixture promotion

First complete the personal-data review in the run record. The files contain the Team ID, bundle ID, key ID and public key.

```bash
cp <record-dir>/b6-ios/ios-attestation-*.json test-vectors/devices/ios-attestation.json
jq -s 'sort_by(.result.signCount)' <record-dir>/b6-ios/ios-assertion-*.json > test-vectors/devices/ios-assertions.json
pnpm --filter @attest-toolkit/apple test
```

The six "recorded iOS device fixtures" tests must run, not skip. Then change one byte of a proof, see a test fail, and restore the file.
