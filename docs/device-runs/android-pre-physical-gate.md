# Android pre-physical gate (Go/No-Go)

## Purpose

Complete every operator and repo step **before** the first physical Android milestone 5 session. This doc stops at dry runs and sign-off—it does **not** execute milestone 5 button runs on a phone.

Physical session: [`docs/superpowers/plans/2026-12-13-1.0-android-device-runs.md`](../superpowers/plans/2026-12-13-1.0-android-device-runs.md) Task 2.

Owner checklist detail: [`android-owner-checklist.md`](./android-owner-checklist.md).

---

## Track A (W2–W3) — Google, Play, keystore

Mirror [`android-owner-checklist.md`](./android-owner-checklist.md) W2 and W3.

- [ ] Play Integrity API enabled on a GCP project.
- [ ] Service-account key JSON on the machine (never commit).
- [ ] Play Console app exists; package name decided (`com.bankhost` or `-PbankHostApplicationId=…`).
- [ ] Play Console → **App integrity** linked to that GCP project.
- [ ] Internal testing or internal app sharing track chosen.
- [ ] `~/.gradle/gradle.properties`: `BANKHOST_UPLOAD_STORE_FILE`, `BANKHOST_UPLOAD_STORE_PASSWORD`, `BANKHOST_UPLOAD_KEY_ALIAS`, `BANKHOST_UPLOAD_KEY_PASSWORD`.

**Exit criterion:** Play Console accepts an AAB upload built with your upload keystore (Track D3).

---

## Track B (local config)

- [ ] `examples/bank-server/.env` from `.env.example`: `ATTEST_MODE=real`, `NODE_ENV=development`, `ANDROID_PACKAGE`, `GCP_PROJECT_NUMBER`, `GOOGLE_APPLICATION_CREDENTIALS_JSON`, `TRUST_PROXY=1`, `ATTEST_RECORD_DIR` (`mkdir -p <dir> && chmod 700 <dir>`).
- [ ] `examples/bank-host/.env`: LAN http URL for debug wire check; **HTTPS tunnel URL** for Play build before `bundleRelease` (see `examples/bank-host/README.md`).
- [ ] JDK 17 and Android SDK:

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export ANDROID_HOME=$HOME/Library/Android/sdk
```

- [ ] HTTPS tunnel tool installed (e.g. ngrok or cloudflared)—no account secrets in this doc.

---

## Track C (repo gate)

From repo root on branch `main` (or your gate branch) with Node **≥ 24**:

```bash
pnpm install
pnpm lint && pnpm format:check && pnpm build && pnpm typecheck && pnpm test && node scripts/docs-guard.mjs
```

- [ ] Full gate exits 0.

**C6 — Simulator Maestro re-gate (optional):** [`2026-12-13-simulators.md`](./2026-12-13-simulators.md) should list honest **Pass** / **Fail** / **not run** per step. For an **Android-only** path to milestone 5, you may **waive C6** when Maestro is not green—but do not mark simulator rows **Pass** without evidence. If you waive C6, say so in the Go/No-Go checklist and refresh the simulators doc before the next iOS or full gate.

---

## Track D (dry runs)

**D1 — Real-mode server start** (do **not** use `pnpm run demo:server`; that is mock-only):

```bash
pnpm run preflight:android-device && pnpm run demo:server:real
```

Logs should show real attestation mode, not the mock banner. Stop the server after the check.

**D2 — LAN health:**

```bash
curl -s http://127.0.0.1:3001/health
```

Expect `{"ok":true}`.

**D3 — Release bundle** (after Track B `JAVA_HOME` / `ANDROID_HOME`):

```bash
cd examples/bank-host/android
./gradlew :app:bundleRelease -PbankHostVersionCode=<n>
```

**D4 — Tunnel health with proxy trust** (`TRUST_PROXY=1` in server `.env`):

```bash
curl -s https://<tunnel-host>/health
```

**D5 — Optional mock on phone/emulator** (not for milestone 5): root `pnpm run demo:server` with `ATTEST_MODE=mock`.

Repo preflight (after Task 2 on branch):

```bash
pnpm run preflight:android-device
# optional: pnpm run preflight:android-device -- --health http://127.0.0.1:3001/health
```

---

## Track E (decisions)

- [ ] **W5:** PR #27 (`1.0.0-rc.1`)—owner decides merge timing; note rc version in the run record if merged.
- [ ] **Package name** locked to match `ANDROID_PACKAGE` and Play Console.
- [ ] **W6 Redis:** skip for the first physical session (memory store is fine).

---

## Go/No-Go

Read this list immediately before [`1.0-android-device-runs` Task 2](../superpowers/plans/2026-12-13-1.0-android-device-runs.md).

### No-Go (do not start the physical session)

- [ ] `pnpm run preflight:android-device` fails or was never run with your real `.env`.
- [ ] You would start the server with `pnpm run demo:server` for milestone 5 (mock-only).
- [ ] `NODE_ENV` is not `development` while you need `ATTEST_RECORD_DIR` or `/debug/wire`.
- [ ] Play has not accepted an AAB upload, or upload keystore Gradle properties are missing.
- [ ] No HTTPS tunnel plan for the Play-installed build, or `TRUST_PROXY` is not `1` in `examples/bank-server/.env`.

### Go (ready for Task 2 physical session)

- [ ] Tracks A–B checkboxes above and in [`android-owner-checklist.md`](./android-owner-checklist.md) are complete.
- [ ] `pnpm run preflight:android-device` exits 0.
- [ ] Repo gate (Track C) is green on the commit you will run against.
- [ ] C6 satisfied **or waived:** Maestro rows in [`2026-12-13-simulators.md`](./2026-12-13-simulators.md) are honest (no false **Pass**); Android-only may waive C6 if you document the waiver here.
- [ ] Dry runs D1–D4 succeeded (real server, `/health`, `bundleRelease`, tunnel `/health`).
- [ ] Copy [`TEMPLATE.md`](./TEMPLATE.md) to `docs/device-runs/<date>-android-<model>.md` for the upcoming session.