# Pre-physical Android gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete every repo and operator step that can be done **before** the first physical Android milestone 5 session (`ATTEST_MODE=real`), so Day 1 is only run-sheet execution—not debugging tooling, env loading, or Play signing surprises.

**Architecture:** Owner-facing Google/Play and local `.env` work stays in checklists and a single Go/No-Go doc. The repo adds a small preflight script (env + record dir, no secret values in output), a `demo:server:real` npm script mirroring the documented `node --env-file` start, a simulator Maestro re-gate on current `main`, and ROADMAP/doc links. No published package API changes. No fixture JSON or run-record content from a real device (that remains [`2026-12-13-1.0-android-device-runs.md`](./2026-12-13-1.0-android-device-runs.md) Task 2+).

**Tech Stack:** Node 24+ (repo engines), ESM scripts (`node:test`), pnpm workspaces, Maestro 1.38+, bank-server / bank-host examples, Markdown device-run docs.

**Spec:**
- [`ROADMAP.md`](../../../ROADMAP.md) Open GA items 0–1 (prep done; milestone 5 not started).
- [`docs/superpowers/plans/2026-12-12-1.0-device-prep.md`](./2026-12-12-1.0-device-prep.md) owner items W2–W5 (W6 Redis optional).
- [`docs/superpowers/plans/2026-12-13-1.0-android-device-runs.md`](./2026-12-13-1.0-android-device-runs.md) Task 2 preflight (Steps 3–5); **out of scope here:** Task 2 session steps, Task 3+ fixtures.
- [`docs/device-runs/android-owner-checklist.md`](../../device-runs/android-owner-checklist.md).

## Global Constraints

- Branch: `feature/pre-physical-android-gate` from current `origin/main`.
- No change to published package APIs (`api-surface.test.ts` unchanged).
- No secrets in git, logs, or preflight stdout (names of env keys only; never print `GOOGLE_APPLICATION_CREDENTIALS_JSON` body).
- `node scripts/docs-guard.mjs` and Prettier pass on every docs commit.
- Gate before merge PR: `pnpm lint && pnpm format:check && pnpm build && pnpm typecheck && pnpm test && node scripts/docs-guard.mjs && pnpm changeset status --since=origin/main`.
- Physical Play steps (upload AAB, tunnel URL on phone) stay **manual** in the Go/No-Go doc; the script must not claim Play readiness when only `.env` is filled.
- Empty changeset only if a published package changes; example/scripts/docs-only may use `.changeset/pre-physical-android-gate.md` with body only, no package bumps, when changeset job requires it.

## Review Focus

1. **Preflight prints credential JSON** — operator pastes logs; script must redact values. Pinned in Task 2 tests (`preflight` output assertions).
2. **`demo:server:real` starts mock or ignores `.env`** — milestone 5 would fail mysteriously. Pinned in Task 3: script must use `node --env-file=examples/bank-server/.env` and not set `ATTEST_ALLOW_MOCK`.
3. **`NODE_ENV=production` with `ATTEST_RECORD_DIR` or `/debug/wire`** — server must refuse or hide dev routes. Pinned in Task 2: preflight fails when `NODE_ENV` is not `development` for Android real gate.
4. **Operator uses `pnpm run demo:server` for real mode** — documented anti-pattern. Pinned in Task 1 Go/No-Go and Task 3 README cross-links.
5. **Simulator gate stale after `main` moves** — false confidence. Pinned in Task 4: re-run Maestro on current HEAD and record SHA in simulators run doc.

---

### Task 1: Go/No-Go operator guide

**Files:**
- Create: `docs/device-runs/android-pre-physical-gate.md`
- Modify: `docs/device-runs/android-owner-checklist.md` (link at top to Go/No-Go)

**Interfaces:**
- Produces: ordered tracks A–E with copy-paste commands and a final Go/No-Go checkbox list executors read before Task 2 of the android device-runs plan.

- [ ] **Step 1: Write `docs/device-runs/android-pre-physical-gate.md`**

  Sections (in order):
  1. **Purpose** — link to android device-runs Task 2; explicitly excludes milestone 5 button runs.
  2. **Track A (W2–W3)** — mirror checklist; exit criterion: AAB upload accepted.
  3. **Track B (local config)** — `examples/bank-server/.env`, `examples/bank-host/.env`, `~/.gradle/gradle.properties`, tunnel tool, JDK 17 / `ANDROID_HOME`.
  4. **Track C (repo gate)** — `pnpm install`, full branch gate, Node ≥24 note, optional Maestro (points to Task 4).
  5. **Track D (dry runs)** — D1 `node --env-file=.env` server start; D2 LAN `/health`; D3 `bundleRelease`; D4 HTTPS tunnel `/health` + `TRUST_PROXY=1`; D5 optional mock-on-phone (`demo:server` + `ATTEST_MODE=mock`).
  6. **Track E (decisions)** — W5 PR #27, package name lock, skip W6 for first session.
  7. **Go/No-Go** — No-Go list (5 bullets) and Go list (6 bullets) from the chat plan; last Go item = copy `TEMPLATE.md` to dated android run file.

- [ ] **Step 2: Link from checklist**

  Add under the title in `android-owner-checklist.md`: “Complete Tracks A–B in [`android-pre-physical-gate.md`](./android-pre-physical-gate.md), then run repo preflight (Task 2 of pre-physical plan).”

- [ ] **Step 3: Verify docs-guard**

  Run: `node scripts/docs-guard.mjs`  
  Expected: exit 0.

- [ ] **Step 4: Commit**

```bash
git add docs/device-runs/android-pre-physical-gate.md docs/device-runs/android-owner-checklist.md
git commit -m "docs: Android pre-physical Go/No-Go gate"
```

---

### Task 2: Android device preflight script

**Files:**
- Create: `scripts/preflight-android-device.mjs`
- Create: `scripts/preflight-android-device.test.mjs`
- Modify: `package.json` (root `scripts` section)

**Interfaces:**
- Consumes: `examples/bank-server/.env.example` key names; env file path default `examples/bank-server/.env`.
- Produces: `preflightAndroidDevice(options?: { envPath?: string; fetch?: typeof fetch }) => { ok: boolean; errors: string[] }` exported from `preflight-android-device.mjs`; CLI exits 1 when `ok` is false.

Required keys (must be present and non-empty after parse):
`ATTEST_MODE` must equal `real`; `NODE_ENV` must equal `development`; `ANDROID_PACKAGE`, `GCP_PROJECT_NUMBER`, `GOOGLE_APPLICATION_CREDENTIALS_JSON`, `ATTEST_RECORD_DIR`, `TRUST_PROXY` (must equal `1`).

Record dir: `ATTEST_RECORD_DIR` must exist and be writable (use `accessSync` with `W_OK`).

Optional `--health http://host:port/health`: when passed, `fetch` must return JSON with `ok: true` (for D1/D2/D4 automation); when omitted, skip network.

CLI must print only `errors[]` lines and a one-line summary; never print env values.

- [ ] **Step 1: Write failing tests**

  In `preflight-android-device.test.mjs` use `node:test`:
  - `parsesEnvFile` ignores comments and blank lines.
  - `preflightAndroidDevice` fails when `ATTEST_MODE=mock`.
  - `preflightAndroidDevice` fails when `NODE_ENV=production`.
  - `preflightAndroidDevice` fails when record dir missing.
  - `preflightAndroidDevice` passes with minimal valid fixture env object + temp writable dir (inject env map; no real `.env` file with secrets in repo).

- [ ] **Step 2: Run tests to verify fail**

  Run: `node --test scripts/preflight-android-device.test.mjs`  
  Expected: FAIL (module or function missing).

- [ ] **Step 3: Implement `preflight-android-device.mjs`**

  Export `parseEnvFile(text: string): Record<string, string>`, `preflightAndroidDevice({ envPath, env?, fetch })`, and CLI when `import.meta.url` is main.

- [ ] **Step 4: Run tests to verify pass**

  Run: `node --test scripts/preflight-android-device.test.mjs`  
  Expected: all PASS.

- [ ] **Step 5: Add root script**

  In `package.json`: `"preflight:android-device": "node scripts/preflight-android-device.mjs"`.

- [ ] **Step 6: Run lint**

  Run: `pnpm run lint:root`  
  Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add scripts/preflight-android-device.mjs scripts/preflight-android-device.test.mjs package.json
git commit -m "feat(scripts): Android pre-physical env preflight"
```

---

### Task 3: Real-mode server start script

**Files:**
- Modify: `package.json` (root)
- Modify: `examples/bank-server/README.md` (create if missing, else add section)
- Modify: `docs/device-runs/android-pre-physical-gate.md` (D1 command references new script)

**Interfaces:**
- Produces: `"demo:server:real": "node --env-file=examples/bank-server/.env --import tsx examples/bank-server/src/index.ts"` (path from repo root; same as plan Task 2 Step 3 android device-runs).

- [ ] **Step 1: Add `demo:server:real` to root `package.json`**

  Do not set `ATTEST_MODE=mock` or `ATTEST_ALLOW_MOCK`.

- [ ] **Step 2: Document in `examples/bank-server/README.md`**

  Short section: mock uses `pnpm run demo:server` from root; milestone 5 uses `pnpm run demo:server:real` after `.env` exists; preflight via `pnpm run preflight:android-device`.

- [ ] **Step 3: Update Go/No-Go D1**

  Prefer `pnpm run preflight:android-device && pnpm run demo:server:real` in `android-pre-physical-gate.md`.

- [ ] **Step 4: Manual smoke (owner machine)**

  With a real local `.env` (not committed): preflight passes; server logs `attest mode=real` and does not print mock banner. Stop server after check.

- [ ] **Step 5: Commit**

```bash
git add package.json examples/bank-server/README.md docs/device-runs/android-pre-physical-gate.md
git commit -m "chore(demo): add demo:server:real for Android device runs"
```

---

### Task 4: Simulator Maestro re-gate on current main

**Files:**
- Create or modify: `docs/device-runs/2026-12-13-simulators.md` (new dated record; keep `2026-12-12-simulators.md` as historical)
- Modify: `docs/device-runs/android-pre-physical-gate.md` (Track C6 — link to new doc)

**Interfaces:**
- Consumes: `examples/maestro/sit-mock.yaml`, `examples/maestro/release-rejects-mock.yaml`; commands from [`2026-12-12-1.0-device-prep-part2.md`](./2026-12-12-1.0-device-prep-part2.md) Task 5.

- [ ] **Step 1: Run full repo gate on branch**

  Run: `pnpm lint && pnpm format:check && pnpm build && pnpm typecheck && pnpm test && node scripts/docs-guard.mjs`  
  Expected: PASS.

- [ ] **Step 2: iOS simulator sit-mock**

  Run: `pnpm run demo:server` (terminal 1); `pnpm run demo:ios` + `maestro test examples/maestro/sit-mock.yaml`  
  Expected: Maestro PASS including Wire check assertion.

- [ ] **Step 3: Android emulator sit-mock**

  Run: `pnpm run demo:android` + `maestro test examples/maestro/sit-mock.yaml`  
  Expected: Maestro PASS.

- [ ] **Step 4: Release rejects mock (one platform minimum)**

  Run release-rejects-mock per README for iOS **or** Android.  
  Expected: Maestro PASS.

- [ ] **Step 5: Write `docs/device-runs/2026-12-13-simulators.md`**

  From `TEMPLATE.md` metadata style: date, `git rev-parse HEAD`, devices used, Pass/Fail table for steps 2–4. Mark Android emulator real-mode optional row **not run** if no GCP in shell.

- [ ] **Step 6: Commit**

```bash
git add docs/device-runs/2026-12-13-simulators.md docs/device-runs/android-pre-physical-gate.md
git commit -m "docs(device-runs): simulator Maestro re-gate on main"
```

---

### Task 5: ROADMAP and android plan cross-links

**Files:**
- Modify: `ROADMAP.md` (Status / Android-first progress paragraph)
- Modify: `docs/superpowers/plans/2026-12-13-1.0-android-device-runs.md` (add “Before Task 2” pointer at top)

**Interfaces:**
- Produces: ROADMAP states Android prep + PR #29 merged; physical session blocked on Go/No-Go + owner W2–W4.

- [ ] **Step 1: Update `ROADMAP.md`**

  Replace reference to `feature/1.0-android-device-runs` with merged state and link `docs/device-runs/android-pre-physical-gate.md`.

- [ ] **Step 2: Add prerequisite line to android device-runs plan**

  After Goal paragraph: “**Prerequisite:** complete [`android-pre-physical-gate.md`](../../device-runs/android-pre-physical-gate.md) and merge this plan’s Tasks 1–5 on `main` before Task 2 physical session.”

- [ ] **Step 3: docs-guard + commit**

```bash
node scripts/docs-guard.mjs
git add ROADMAP.md docs/superpowers/plans/2026-12-13-1.0-android-device-runs.md
git commit -m "docs: link pre-physical gate before Android milestone 5"
```

---

### Task 6: Owner completion (not a code task)

**Files:** none (operator only)

**Interfaces:**
- Consumes: Tasks 1–5 merged; owner local `.env` and Gradle props.

- [ ] **Step 1: Complete Tracks A–B** in `android-pre-physical-gate.md` (W2–W4, all checkboxes).

- [ ] **Step 2: Run dry runs D1–D4**; optional D5 mock-on-phone.

- [ ] **Step 3: Sign Go/No-Go** — all Go checkboxes ticked; create empty run record file from template.

- [ ] **Step 4: Start physical testing** — execute [`2026-12-13-1.0-android-device-runs.md`](./2026-12-13-1.0-android-device-runs.md) Task 2 only.

---

## Self-review

| Check | Result |
|-------|--------|
| Spec: prep before milestone 5, not session itself | Tasks 1–5 repo; Task 6 owner exit |
| W2–W5 covered | Task 1 + Task 6 |
| env-file start, not demo:server | Task 3 |
| No secrets in preflight | Task 2 Review Focus #1 |
| Simulator freshness | Task 4 |
| Android device-runs Task 2+ out of scope | Stated in Goal |
| Gap: Gradle keystore not machine-verifiable in CI | Documented in Task 1 Track A; script does not assert upload props |

---

## Execution handoff

Plan saved to `docs/superpowers/plans/2026-12-13-pre-physical-android-gate.md`.

**Recommendation: Native** — five small tasks (one doc-heavy, one script + tests, thin wiring, one manual Maestro pass, ROADMAP). Low coupling; mistakes are caught by preflight tests and Maestro before any Play upload.

Please review the plan. Which execution approach would you prefer?

- **Subagent-driven** — fresh implementer + reviewer per task; best if you want strict gates on the preflight script.
- **Native** — single session implementation, one whole-branch review at the end.

Does the plan capture what you want, and which approach should we use?