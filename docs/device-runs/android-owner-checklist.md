# Android device run — owner checklist (W2–W4)

Complete Tracks A–B in [`android-pre-physical-gate.md`](./android-pre-physical-gate.md), then run repo preflight (Task 2 of pre-physical plan).

Complete before the physical milestone 5 session in [`docs/superpowers/plans/2026-12-13-1.0-android-device-runs.md`](../superpowers/plans/2026-12-13-1.0-android-device-runs.md).

## W2 — Google Cloud and Play Console

- [ ] Play Integrity API enabled on a GCP project.
- [ ] Service-account key JSON on the machine (never commit or paste into chat logs).

If the Cloud console asks for a **billing account** to enable Play Integrity API or create keys, **stop** and tell the agent—the no-cost plan may be invalid.

**Play path only (deferred):**

- [ ] Play Console app exists; package name decided (`com.bankhost` or your `-PbankHostApplicationId=…`).
- [ ] Play Console → **App integrity** linked to that GCP project.
- [ ] Distribution track chosen: **internal testing** (recommended) or **internal app sharing**.

## W3 — Upload keystore

**Play path only (deferred).** In `~/.gradle/gradle.properties`:

- [ ] `BANKHOST_UPLOAD_STORE_FILE` (absolute path to the keystore)
- [ ] `BANKHOST_UPLOAD_STORE_PASSWORD`
- [ ] `BANKHOST_UPLOAD_KEY_ALIAS`
- [ ] `BANKHOST_UPLOAD_KEY_PASSWORD`

## W4 — Phone, LAN, HTTPS tunnel

- [ ] Physical Android phone on the same LAN as the dev machine.
- [ ] **Wire check** uses the **sideloaded debug** APK and a LAN **http** `BANK_API_URL` (see `examples/bank-host/README.md`).

**No-cost path:** sideloaded debug + LAN http for Wire check, Setup attest, Send transfer (with `DEMO_ALLOW_SIDELOAD=1` on the server), Tamper, Replay, and Send unverified.

**Play path only (deferred):**

- [ ] Phone with Play Store; HTTPS tunnel to bank-server (e.g. ngrok or cloudflared) for the **Play-installed** build.
- [ ] **Send transfer 200** uses the **Play-installed** build and **https** `BANK_API_URL` — set tunnel URL in `examples/bank-host/.env` **before** `bundleRelease` and Metro `--reset-cache`.
- [ ] Two builds, two URLs: **debug** + LAN http → Wire check; **Play** + HTTPS tunnel → Setup attest + Send 200 only.
- [ ] **Tamper**, **Replay**, **Send unverified** → **debug** APK + LAN http only (`__DEV__` buttons; not on Play release).

## Server environment (`examples/bank-server/.env`)

Names from `examples/bank-server/.env.example`:

- [ ] `ATTEST_MODE=real`
- [ ] `NODE_ENV=development`
- [ ] `ANDROID_PACKAGE` matches the app package name
- [ ] `GCP_PROJECT_NUMBER`
- [ ] `GOOGLE_APPLICATION_CREDENTIALS_JSON` (one line; secret)
- [ ] `TRUST_PROXY=1` when the app hits the server through a tunnel (**Play path**; not required for no-cost LAN http sideload)
- [ ] `DEMO_ALLOW_SIDELOAD=1` for the no-cost sideload path (development only; run preflight with `--sideload`)
- [ ] `ATTEST_RECORD_DIR` — directory created with `mkdir -p <dir> && chmod 700 <dir>`

iOS device prep is deferred: [`docs/superpowers/plans/2026-12-13-1.0-ios-device-runs.md`](../superpowers/plans/2026-12-13-1.0-ios-device-runs.md).