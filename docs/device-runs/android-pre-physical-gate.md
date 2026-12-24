# Android pre-physical gate (Go/No-Go)

## Purpose

Complete every operator and repo step **before** the first physical Android milestone 5 session. This doc stops at dry runs and sign-off—it does **not** execute milestone 5 button runs on a phone.

Physical session: [`docs/superpowers/plans/2026-12-13-1.0-android-device-runs.md`](../superpowers/plans/2026-12-13-1.0-android-device-runs.md) Task 2.

Owner checklist detail: [`android-owner-checklist.md`](./android-owner-checklist.md).

---

## Track A — Google Cloud and Play (choose one path)

Mirror [`android-owner-checklist.md`](./android-owner-checklist.md) W2 and W3.

### A1 — No-cost path (GCP only)

- [x] Play Integrity API enabled on a GCP project.
- [x] Service-account key JSON on the machine (never commit).
- [x] Project number in both `examples/bank-server/.env` (`GCP_PROJECT_NUMBER`) and `examples/bank-host/.env` (`ANDROID_CLOUD_PROJECT_NUMBER`).
- [x] Package name decided (`com.bankhost` or `-PbankHostApplicationId=…`); must match `ANDROID_PACKAGE` on the server.

If the Cloud console **requires a billing account** to enable Play Integrity API or create keys, **stop** and use the Play path or change the plan.

**Exit criterion (no-cost):** D1 with `--sideload` succeeds, and the startup line ends with `recording=on, app=any`. The transfer checks (428 without the switch, 200 with it) are part of the physical session, in device-runs plan Task 2 Step 5c.

### A2 — Play path (deferred)

- [ ] Play Console app exists; **App integrity** linked to that GCP project.
- [ ] Internal testing or internal app sharing track chosen.
- [ ] `~/.gradle/gradle.properties`: `BANKHOST_UPLOAD_STORE_FILE`, `BANKHOST_UPLOAD_STORE_PASSWORD`, `BANKHOST_UPLOAD_KEY_ALIAS`, `BANKHOST_UPLOAD_KEY_PASSWORD`.

**Exit criterion (Play):** Play Console accepts an AAB upload built with your upload keystore (Track D4).

---

## Track B (local config)

**No-cost path:** add `DEMO_ALLOW_SIDELOAD=1` to `examples/bank-server/.env` (development only). Preflight must use `--sideload` when it is set. `TRUST_PROXY=1` is **not** required for LAN http sideload.

**Play path:** keep `TRUST_PROXY=1` when the app hits the server through a tunnel.

- [x] `examples/bank-server/.env` from `.env.example`: `ATTEST_MODE=real`, `NODE_ENV=development`, `ANDROID_PACKAGE`, `GCP_PROJECT_NUMBER`, `GOOGLE_APPLICATION_CREDENTIALS_JSON`, `ATTEST_RECORD_DIR` as an **absolute** path (`mkdir -p <dir> && chmod 700 <dir>`).
- [x] Do not export any server key in your shell. The server `.env` must be the only source: shell variables override it, and preflight rejects them.
- [x] `examples/bank-host/.env`: `ATTEST_MODE=real`, `ANDROID_CLOUD_PROJECT_NUMBER` equal to the server `GCP_PROJECT_NUMBER`, and `BANK_API_URL`: LAN **http** URL for the sideloaded debug build. **Play path only:** HTTPS tunnel URL before `bundleRelease` (see `examples/bank-host/README.md`).
- [x] JDK 17 and Android SDK:

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export ANDROID_HOME=$HOME/Library/Android/sdk
```

- [ ] HTTPS tunnel tool installed (Play path only; e.g. ngrok or cloudflared)—no account secrets in this doc.

---

## Track C (repo gate)

From repo root on branch `main` (or your gate branch) with Node **≥ 24**:

```bash
pnpm install
pnpm lint && pnpm format:check && pnpm build && pnpm typecheck && pnpm test && pnpm test:scripts && node scripts/docs-guard.mjs
```

- [x] Full gate exits 0.

**C6 — Simulator Maestro re-gate (optional):** [`2026-12-15-simulators.md`](./2026-12-15-simulators.md) should list honest **Pass** / **Fail** / **not run** per step. For an **Android-only** path to milestone 5, you may **waive C6** when Maestro is not green—but do not mark simulator rows **Pass** without evidence. If you waive C6, say so in the Go/No-Go checklist and refresh the simulators doc before the next iOS or full gate.

---

## Track D (dry runs)

### No-cost path

**D1 — Real-mode server start** (do **not** use `pnpm run demo:server`; that is mock-only):

```bash
pnpm run preflight:android-device -- --sideload && pnpm run demo:server:real
```

The startup line must end with `recording=on, app=any`. **Keep this server running** for D2. Skip D3 (tunnel) and D4 (release bundle).

If the phone reaches the server through an HTTPS tunnel, set `TRUST_PROXY=1`. Preflight checks this.

**D2 — LAN health from the phone:** open `http://<computer LAN IP>:3001/health` in the phone browser. Expect `{"ok":true}`. A request to `127.0.0.1` on the computer does not prove the phone can reach the server.

Repo preflight:

```bash
pnpm run preflight:android-device -- --sideload
# optional, with the server running: add --health http://<LAN-IP>:3001/health
```

### Play path (deferred)

**D1 — Real-mode server start:**

```bash
pnpm run preflight:android-device && pnpm run demo:server:real
```

The startup line must read `attest mode=real, trust proxy=1, recording=on`. **Keep this server running** for D2–D3.

**D2 — LAN health from the phone:** same as no-cost.

**D3 — Tunnel health from the phone:** start the tunnel to port 3001, then open `https://<tunnel-host>/health` in the phone browser. Expect `{"ok":true}`. The D1 startup line of this same server must show `trust proxy=1`. Stop the server only after D3.

**D4 — Release bundle** (after Track B `JAVA_HOME` / `ANDROID_HOME`). The bundle bakes in `BANK_API_URL`, so do this step after D3. Set `BANK_API_URL` in `examples/bank-host/.env` to the D3 tunnel URL, then:

```bash
pnpm run preflight:android-device -- --play
cd examples/bank-host/android
./gradlew :app:bundleRelease -PbankHostVersionCode=<n>
```

**D5 — Optional mock on phone/emulator** (not for milestone 5): root `pnpm run demo:server` with `ATTEST_MODE=mock`.

```bash
pnpm run preflight:android-device
pnpm run preflight:android-device -- --play
# optional: add --health https://<tunnel-host>/health
```

---

## Track E (decisions)

- [x] **W5:** PR #27 (`1.0.0-rc.1`)—owner decides merge timing; note rc version in the run record if merged.
- [x] **Package name** locked to match `ANDROID_PACKAGE` (and Play Console on the Play path).
- [x] **W6 Redis:** skip for the first physical session (memory store is fine).

---

## Go/No-Go

**The Go result of 2026-12-20 is out of date:** the code changed after it. Repeat Tracks B to D and this list on the commit under test before a physical session.

Read this list immediately before [`1.0-android-device-runs` Task 2](../superpowers/plans/2026-12-13-1.0-android-device-runs.md).

### No-Go (do not start the physical session)

- [ ] Preflight failed or was never run with your real `.env` files (`--sideload` on the no-cost path; `--play` before a Play bundle on the Play path).
- [ ] **No-cost:** with `DEMO_ALLOW_SIDELOAD=1`, the startup line does not end with `recording=on, app=any`.
- [ ] **Play path:** startup line behind the tunnel does not show `trust proxy=1` and `recording=on`.
- [ ] You would start the server with `pnpm run demo:server` for milestone 5 (mock-only).
- [ ] `NODE_ENV` is not `development` while you need `ATTEST_RECORD_DIR` or `/debug/wire`.
- [ ] **Play path only:** Play has not accepted an AAB upload, upload keystore Gradle properties are missing, no HTTPS tunnel plan, or `TRUST_PROXY` is not `1` in `examples/bank-server/.env`.

### Go (ready for Task 2 physical session)

- [x] Tracks A–B checkboxes above and in [`android-owner-checklist.md`](./android-owner-checklist.md) are complete for your chosen path (A1 no-cost **or** A2 Play).
- [x] **No-cost:** `pnpm run preflight:android-device -- --sideload` exits 0.
- [ ] **Play path:** `pnpm run preflight:android-device` and `pnpm run preflight:android-device -- --play` (after tunnel URL) exit 0.
- [x] Repo gate (Track C) is green on the commit you will run against.
- [x] Go/No-Go was run on the commit SHA that the run record cites. Only `docs/device-runs/` commits may sit on top of it.
- [x] C6 satisfied **or waived:** Maestro rows in [`2026-12-15-simulators.md`](./2026-12-15-simulators.md) are honest (no false **Pass**); Android-only may waive C6 if you document the waiver here.
  - **C6 waiver (2026-12-20, Galaxy S26 Ultra, `cd6be10`):** waived for this Android-only no-cost run. Simulator rows are not changed. Refresh them before the next iOS or full gate.
- [x] **No-cost:** dry runs D1–D2 succeeded (real server, LAN `/health`).
- [ ] **Play path:** dry runs D1–D4 succeeded (real server, LAN `/health`, tunnel `/health`, `bundleRelease` with the tunnel URL).
- [x] Copy [`TEMPLATE.md`](./TEMPLATE.md) to `docs/device-runs/<session-date>-android-<model>.md` for the upcoming session.