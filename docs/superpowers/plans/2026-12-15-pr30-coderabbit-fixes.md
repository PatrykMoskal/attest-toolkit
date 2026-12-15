# PR #30 CodeRabbit fixes and pre-device closeout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix all 8 inline and 3 architecture CodeRabbit findings on PR #30, close the review gaps found on 2026-12-15, and leave the repo with nothing left to do before the physical Android session except the owner items W2–W4.

**Architecture:** The preflight script checks the configuration that the server and the app will really use. It reads `.env` files with Node's own parser (`util.parseEnv`), rejects shell variables that would override the server file, cross-checks the app `.env`, and prints fixed messages only (no values, no paths, no URLs). bank-server prints its effective trust-proxy and recording state at startup, so the operator can confirm them on the running instance. Docs give one launch path (`pnpm run demo:server:real` from the repo root) and one absolute record directory.

**Tech Stack:** Node 24 (`.nvmrc`), ESM scripts with `node:test`, bank-server (Express 4, Vitest 2), pnpm and turbo, Markdown device-run docs.

**Spec:**
- PR #30 CodeRabbit review 6338151736: inline comments 4919029306, 4919029314, 4919029326, 4919029338, 4919029347, 4919029357, 4919029368, 4919029379, and the 3 architecture findings.
- The 2026-12-15 review of the branch (preflight does not check the bank-host `.env`; `scripts/*.test.mjs` does not run in CI; the iOS CI job was cancelled because no runner was free; the 12-13 simulator record ran on Node 20).
- [`docs/superpowers/plans/2026-12-13-pre-physical-android-gate.md`](./2026-12-13-pre-physical-android-gate.md): Global Constraints still apply.

## Global Constraints

- Branch: `feature/pre-physical-android-gate` (PR #30). Do not open a new PR.
- No change to published package APIs. Only `scripts/`, `examples/bank-server/`, `package.json`, `.github/workflows/ci.yml` and docs change.
- Preflight output contains env key names and fixed text only. Never print a value, a file path from the arguments or the environment, a URL, or text from a caught exception. The one exception is an HTTP status number.
- bank-server: never log `ATTEST_RECORD_DIR` or credentials (this rule exists already in `app.ts`).
- Docs: short, plain sentences. `node scripts/docs-guard.mjs` and Prettier must pass.
- No package changeset (no published package changes).
- End each commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Do not push, reply to, or resolve PR threads unless the owner asks.
- Branch gate before hand-back:
  `pnpm lint && pnpm format:check && pnpm build && pnpm typecheck && pnpm test && pnpm test:scripts && node scripts/docs-guard.mjs && pnpm changeset status --since=origin/main`

## Review Focus

1. **The `.env` file has CRLF line endings** (it was saved by a Windows editor): the values must be the same as with LF. Pinned in Task 1 (`CRLF env file parses like LF`).
2. **The health URL hangs** (the tunnel is down or blocks the request): preflight must fail within the timeout and print a fixed message. Pinned in Task 1 (`health check times out with a fixed message`).
3. **The credentials JSON is double-quoted in `.env`**: Node turns `\n` in `private_key` into real newlines, so the server stops with "not valid JSON". Preflight must report the same failure without printing the value. Pinned in Task 1 (`double-quoted credentials with \n are reported invalid`).
4. **`ATTEST_RECORD_DIR` is relative**: preflight runs from the repo root, but a session started from `examples/bank-server` resolves the path elsewhere. Pinned in Task 1 (`relative ATTEST_RECORD_DIR fails`).
5. **`examples/bank-host/.env` does not exist** (the operator copied only the server file): preflight must report it and not crash. Pinned in Task 2 (`missing app env file is reported`).

---

### Task 1: Preflight reads the effective server environment and prints nothing sensitive

Fixes CodeRabbit 4919029347 (parser), 4919029357 (shell precedence), 4919029368 (directory), 4919029379 (redaction), architecture findings 2 and 3. Also makes the script tests run in CI.

**Files:**
- Modify: `scripts/preflight-android-device.mjs`
- Modify: `scripts/preflight-android-device.test.mjs`
- Modify: `package.json` (add `test:scripts`)
- Modify: `.github/workflows/ci.yml` (node job: run `pnpm test:scripts` after `pnpm test`)

**Interfaces:**
- Produces:
  ```js
  export async function preflightAndroidDevice(options?: {
    envPath?: string;                 // default "examples/bank-server/.env"
    env?: Record<string, string>;     // injected server env; skips the file
    processEnv?: Record<string, string | undefined>; // default process.env
    healthUrl?: string;
    healthTimeoutMs?: number;         // default 5000
    fetch?: typeof fetch;
  }): Promise<{ ok: boolean; errors: string[] }>
  ```
  Task 2 adds `appEnvPath`, `appEnv` and `play` to the same options object.
- Removes the `parseEnvFile` export. Files are read with `parseEnv` from `node:util`.
- `package.json` script: `"test:scripts": "node --test scripts/*.test.mjs"`.

Fixed error messages (tests match on these substrings):

| Condition | Message |
|---|---|
| Server file cannot be read | `Cannot read the server env file` |
| `ATTEST_MODE` is not `real` | `ATTEST_MODE must be real (not mock)` (unchanged) |
| `NODE_ENV` is not `development` | `NODE_ENV must be development for Android real gate` (unchanged) |
| `TRUST_PROXY` is not `1` | `TRUST_PROXY must be 1 …` (unchanged) |
| A required key is missing or empty | `Missing or empty: <KEY>` (unchanged) |
| A key in `OVERRIDE_KEYS` is defined in `processEnv` | `Shell variable <KEY> overrides the server .env file; unset it before demo:server:real` |
| `GCP_PROJECT_NUMBER` is not `/^[1-9]\d*$/` | `GCP_PROJECT_NUMBER must be a positive integer` |
| Credentials do not parse to a JSON object | `GOOGLE_APPLICATION_CREDENTIALS_JSON is not a valid JSON object (value not shown)` |
| `ATTEST_RECORD_DIR` is not absolute | `ATTEST_RECORD_DIR must be an absolute path` |
| `ATTEST_RECORD_DIR` is not a writable directory | `ATTEST_RECORD_DIR is not a writable directory` |
| Health returns a status other than 2xx | `Health check failed: HTTP <status>` |
| Health body is not `{ ok: true }` | `Health check failed: response is not {"ok":true}` |
| Health fetch throws or times out | `Health check failed: no response (network error or timeout)` |

`OVERRIDE_KEYS` = `ATTEST_MODE`, `ATTEST_ALLOW_MOCK`, `NODE_ENV`, `TRUST_PROXY`, `ANDROID_PACKAGE`, `GCP_PROJECT_NUMBER`, `GOOGLE_APPLICATION_CREDENTIALS_JSON`, `ATTEST_RECORD_DIR`. This rejects the conflict instead of merging the two sources, because a value from the shell is invisible in the file the operator checks.

- [ ] **Step 1: Write the failing tests**

Update every existing test to pass `processEnv: {}`. Replace the `parseEnvFile` test. Add these tests (`dir` is a `fs.mkdtempSync` directory; `writeEnv(lines)` writes a temp `.env` file and returns its path):

```js
test("quoted values and inline comments parse like node --env-file", async () => {
  // ATTEST_MODE="real", TRUST_PROXY='1', NODE_ENV=development # dev, plus the other valid keys
  const r = await preflightAndroidDevice({ envPath: writeEnv(quotedLines), processEnv: {} });
  assert.deepEqual(r.errors, []);
});
test("CRLF env file parses like LF", async () => {
  const r = await preflightAndroidDevice({ envPath: writeEnv(validLines, "\r\n"), processEnv: {} });
  assert.deepEqual(r.errors, []);
});
test("shell variable overriding the file fails without printing its value", async () => {
  const r = await preflightAndroidDevice({ env: minimalValidEnv(dir), processEnv: { ATTEST_MODE: "mock" } });
  assert.ok(r.errors.some((e) => e.includes("Shell variable ATTEST_MODE overrides")));
  assert.ok(!r.errors.join("\n").includes("mock"));
});
test("writable regular file as ATTEST_RECORD_DIR fails", async () => {
  const file = path.join(dir, "f"); fs.writeFileSync(file, "");
  const r = await preflightAndroidDevice({ env: minimalValidEnv(file), processEnv: {} });
  assert.ok(r.errors.includes("ATTEST_RECORD_DIR is not a writable directory"));
});
test("relative ATTEST_RECORD_DIR fails", async () => {
  const r = await preflightAndroidDevice({ env: minimalValidEnv("fixtures"), processEnv: {} });
  assert.ok(r.errors.includes("ATTEST_RECORD_DIR must be an absolute path"));
});
test("double-quoted credentials with \\n are reported invalid", async () => {
  // GOOGLE_APPLICATION_CREDENTIALS_JSON="{\"private_key\":\"a\\nb\"}" in the file
  const r = await preflightAndroidDevice({ envPath: writeEnv(dqCredLines), processEnv: {} });
  assert.ok(r.errors.some((e) => e.startsWith("GOOGLE_APPLICATION_CREDENTIALS_JSON is not a valid JSON object")));
});
test("health check times out with a fixed message", async () => {
  const never = () => new Promise(() => {});
  const r = await preflightAndroidDevice({ env: minimalValidEnv(dir), processEnv: {},
    healthUrl: "http://user:pw@host/health", fetch: never, healthTimeoutMs: 50 });
  assert.deepEqual(r.errors, ["Health check failed: no response (network error or timeout)"]);
});
test("health errors never contain the URL or exception text", async () => {
  const boom = async () => { throw new Error("http://user:pw@host/health refused"); };
  const r = await preflightAndroidDevice({ env: minimalValidEnv(dir), processEnv: {},
    healthUrl: "http://user:pw@host/health", fetch: boom });
  assert.ok(!r.errors.join("\n").includes("pw"));
});
test("CLI never prints the --env path or ATTEST_RECORD_DIR", () => {
  // spawn with --env <tmp>/.env whose ATTEST_RECORD_DIR is a missing absolute path;
  // assert status 1 and stdout+stderr contain neither path
});
```

Note: the injected `fetch` must receive an `AbortSignal` (`AbortSignal.timeout(healthTimeoutMs)`) so a real fetch aborts. The timeout test also races the fetch against the same signal, so a fetch that ignores the signal still ends.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test scripts/preflight-android-device.test.mjs`
Expected: FAIL. The new tests fail (the quoted values, the shell override, the regular file, the relative path, the health messages). The `parseEnvFile` import is gone from the test file.

- [ ] **Step 3: Implement the checks in `scripts/preflight-android-device.mjs`**

Read files with `parseEnv(readFileSync(path, "utf8"))`. Check the directory with `statSync(dir).isDirectory()` plus `accessSync(dir, constants.W_OK)` inside one try block. Check the path with `path.isAbsolute`. Keep the existing rule that the health check runs only when there are no other errors. `main()` keeps printing `preflight: ok` or `preflight: failed`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test scripts/preflight-android-device.test.mjs`
Expected: PASS, all tests.

- [ ] **Step 5: Wire the script tests into the root and CI**

Add `test:scripts` to `package.json`. In the `node` job of `.github/workflows/ci.yml`, add `- run: pnpm test:scripts` directly after `- run: pnpm test`.
Run: `pnpm test:scripts`
Expected: PASS. It also runs `ci-pick-simulator.test.mjs`.

- [ ] **Step 6: Commit**

```bash
git add scripts/preflight-android-device.mjs scripts/preflight-android-device.test.mjs package.json .github/workflows/ci.yml
git commit -m "fix(preflight): Node env parsing, shell overrides, record dir type, redacted output"
```

---

### Task 2: Preflight cross-checks the bank-host `.env`

The 2026-12-15 review: an app `ANDROID_CLOUD_PROJECT_NUMBER` of `0` gives `E_NOT_CONFIGURED`. A value that differs from the server's `GCP_PROJECT_NUMBER` makes every decode fail. React Native fixes these values when it builds the bundle, so a mistake costs a rebuild and a new Play upload.

**Files:**
- Modify: `scripts/preflight-android-device.mjs`
- Modify: `scripts/preflight-android-device.test.mjs`

**Interfaces:**
- Consumes: `preflightAndroidDevice` options from Task 1.
- Produces: new options `appEnvPath?: string` (default `"examples/bank-host/.env"`), `appEnv?: Record<string, string>` (injected; skips the file), `play?: boolean` (CLI flag `--play`). Existing tests from Task 1 must pass `appEnv: validAppEnv` (`{ ATTEST_MODE: "real", ANDROID_CLOUD_PROJECT_NUMBER: "123456789", BANK_API_URL: "https://example.test" }`).

Fixed messages:

| Condition | Message |
|---|---|
| App file cannot be read | `Cannot read the app env file (examples/bank-host/.env)` (the default path is a constant, so printing it is allowed; do not print an `--app-env` path) |
| App `ATTEST_MODE` is not `real` | `App ATTEST_MODE must be real` |
| App number is not `/^[1-9]\d*$/` | `App ANDROID_CLOUD_PROJECT_NUMBER must be a positive integer` |
| App number differs from server `GCP_PROJECT_NUMBER` | `App ANDROID_CLOUD_PROJECT_NUMBER does not match server GCP_PROJECT_NUMBER` |
| `BANK_API_URL` is empty | `App BANK_API_URL is empty (the emulator default does not reach a phone)` |
| `--play` and `BANK_API_URL` does not start with `https://` | `App BANK_API_URL must be https for the Play build (--play)` |

- [ ] **Step 1: Write the failing tests**

```js
test("missing app env file is reported", async () => {
  const r = await preflightAndroidDevice({ env: minimalValidEnv(dir), processEnv: {}, appEnvPath: path.join(dir, "none") });
  assert.ok(r.errors.some((e) => e.startsWith("Cannot read the app env file")));
  assert.ok(!r.errors.join("\n").includes(dir));
});
test("app project number 0 fails", async () => { /* appEnv ANDROID_CLOUD_PROJECT_NUMBER "0" → "must be a positive integer" */ });
test("app project number differs from server", async () => { /* "987" vs server "123456789" → "does not match" */ });
test("app ATTEST_MODE mock fails", async () => { /* → "App ATTEST_MODE must be real" */ });
test("empty BANK_API_URL fails", async () => { /* → "App BANK_API_URL is empty" */ });
test("--play requires https BANK_API_URL; http is fine without it", async () => {
  const http = { ...validAppEnv, BANK_API_URL: "http://192.168.1.5:3001" };
  const base = { env: minimalValidEnv(dir), processEnv: {}, appEnv: http };
  assert.deepEqual((await preflightAndroidDevice(base)).errors, []);
  assert.ok((await preflightAndroidDevice({ ...base, play: true })).errors
    .includes("App BANK_API_URL must be https for the Play build (--play)"));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test scripts/preflight-android-device.test.mjs`
Expected: FAIL on the 6 new tests.

- [ ] **Step 3: Implement the app checks and the `--play` and `--app-env` CLI flags**

Read the app file with `parseEnv` too. Do not apply the shell-override rule to the app file.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test:scripts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/preflight-android-device.mjs scripts/preflight-android-device.test.mjs
git commit -m "feat(preflight): cross-check bank-host .env project number, mode and URL"
```

---

### Task 3: bank-server shows its effective state; `demo:server:real` builds its dependencies

Fixes CodeRabbit 4919029338 and architecture finding 1 (the operator must confirm trust proxy on the instance that the tunnel reaches).

**Files:**
- Modify: `examples/bank-server/src/app.ts` (return value, new `startupLine`)
- Modify: `examples/bank-server/src/index.ts` (use `startupLine`)
- Modify: `examples/bank-server/src/app.test.ts`
- Modify: `package.json` (`demo:server:real`)

**Interfaces:**
- Produces: `createBankServer(env)` also returns `trustProxy: boolean | number | string | undefined` (the parsed value it already computes) and `recording: boolean` (true when recording hooks were installed, which is the existing `records` value).
- Produces: `export function startupLine(port: number, bank: { mode: "mock" | "real"; trustProxy: boolean | number | string | undefined; recording: boolean }): string`, which returns
  `bank-server listening on :<port> (attest mode=<mode>, trust proxy=<value or "off">, recording=<"on" | "off">)`.
  It never contains the record path.

- [ ] **Step 1: Write the failing tests in `app.test.ts`**

```ts
it("startupLine shows mode, trust proxy and recording state, never the record path", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const bank = build({ ...mockEnv, TRUST_PROXY: "1", ATTEST_RECORD_DIR: "/tmp/secret-dir" });
  const line = startupLine(3001, bank);
  expect(line).toBe("bank-server listening on :3001 (attest mode=mock, trust proxy=1, recording=off)");
  expect(line).not.toContain("/tmp/secret-dir");
  log.mockRestore();
});
it("startupLine says trust proxy=off when TRUST_PROXY is unset", () => {
  expect(startupLine(3001, build(mockEnv))).toContain("trust proxy=off");
});
```

Add one case with `recording=on`. Use the real-mode Google env shape that the existing recording tests use, with fake credentials JSON. If no existing test builds real mode with Google hooks, assert `bank.recording === true` with an injected credentials object that `createGoogleApiDecodeHooks` accepts.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter bank-server test`
Expected: FAIL with "startupLine is not exported".

- [ ] **Step 3: Implement `startupLine` and the new return fields; use it in `index.ts`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter bank-server test && pnpm --filter bank-server typecheck && pnpm --filter bank-server lint`
Expected: PASS (24 existing tests and the new ones).

- [ ] **Step 5: Make `demo:server:real` build its dependencies first**

`package.json`:
`"demo:server:real": "node scripts/ensure-bank-deps.mjs && node --env-file=examples/bank-server/.env --import tsx examples/bank-server/src/index.ts"`
Verify: move `packages/attest-core/dist` to the scratchpad. Run `pnpm run demo:server:real` with a throwaway `.env` that has `ATTEST_MODE=mock`, `ATTEST_ALLOW_MOCK=1` and `NODE_ENV=development`. Expected: "Building attest packages…", then the new startup line. Stop the server. No restore is needed: the build recreates `dist`. Move any real `.env` aside before the check and restore it after. Do not leave the throwaway `.env` behind.

- [ ] **Step 6: Commit**

```bash
git add examples/bank-server/src/app.ts examples/bank-server/src/index.ts examples/bank-server/src/app.test.ts package.json
git commit -m "feat(bank-server): startup line shows trust proxy and recording; demo:server:real builds deps"
```

---

### Task 4: Operator docs match the new checks and one launch path

Fixes CodeRabbit 4919029306 (keep the server running), 4919029314 (LAN health from the phone), 4919029326 (circular prerequisite), and the doc parts of architecture findings 1 and 2.

**Files:**
- Modify: `docs/device-runs/android-pre-physical-gate.md`
- Modify: `docs/superpowers/plans/2026-12-13-1.0-android-device-runs.md` (line 7 prerequisite; Task 2 Step 3; Step 5a)
- Modify: `examples/bank-server/README.md`

- [ ] **Step 1: Edit `android-pre-physical-gate.md`**

- Track B: `ATTEST_RECORD_DIR` must be an **absolute** path. Add the app `.env` items: `ATTEST_MODE=real`, `ANDROID_CLOUD_PROJECT_NUMBER` equal to the server's `GCP_PROJECT_NUMBER`, and `BANK_API_URL` (LAN http for the debug Wire check, https tunnel URL for the Play build). Say: do not export any server key in your shell. The server `.env` must be the only source.
- Track D: D1 starts the server and **keeps it running**. Run D2–D4 in a second terminal. D1 passes when the startup line reads `attest mode=real, trust proxy=1, recording=on`. D2 opens `http://<computer LAN IP>:3001/health` **in the phone browser**. D4 opens `https://<tunnel-host>/health` in the phone browser. Stop the server only after D4.
- Repo preflight block: `pnpm run preflight:android-device` before the debug Wire check. `pnpm run preflight:android-device -- --play` after you set the tunnel URL and before `bundleRelease`.
- Go/No-Go: add "the startup line on the instance behind the tunnel does not show `trust proxy=1` and `recording=on`" to No-Go. Change the preflight Go item so it requires both runs.

- [ ] **Step 2: Edit `2026-12-13-1.0-android-device-runs.md`**

- Line 7: "complete `android-pre-physical-gate.md` and merge the pre-physical plan (`2026-12-13-pre-physical-android-gate.md`, PR #30) on `main` before the Task 2 physical session."
- Task 2 Step 3: replace `cd examples/bank-server && node --env-file=.env …` with `pnpm run preflight:android-device -- --play && pnpm run demo:server:real` from the repo root. Use an absolute `<record-dir>`. Check the startup line as in D1.
- Step 5a: after the first `Send transfer 200`, run `ls -t <record-dir> | head -3`. A new `android-token-*.json` must appear. If none appears, stop and fix the recording before you continue: a session without a fixture does not satisfy B6.

- [ ] **Step 3: Edit `examples/bank-server/README.md`**

State that `demo:server:real` builds the workspace packages when needed. State that `ATTEST_RECORD_DIR` must be absolute, and that shell variables override `.env` (preflight rejects them). Add the final newline.

- [ ] **Step 4: Verify docs**

Run: `pnpm format:check && node scripts/docs-guard.mjs`
Expected: both exit 0.

- [ ] **Step 5: Commit**

```bash
git add docs/device-runs/android-pre-physical-gate.md docs/superpowers/plans/2026-12-13-1.0-android-device-runs.md examples/bank-server/README.md
git commit -m "docs: pre-physical gate keeps server up, phone-side health, one launch path"
```

---

### Task 5: Re-gate on Node 24 and refresh the simulator record

Closes the evidence gaps from the 2026-12-15 review. Record a step that you cannot run as **not run**. Never mark a step **Pass** without evidence.

**Files:**
- Create: `docs/device-runs/2026-12-15-simulators.md` (copy the structure of `2026-12-13-simulators.md`)
- Modify: `docs/device-runs/android-pre-physical-gate.md` (C6 link points at the 12-15 record)

- [ ] **Step 1: Branch gate on Node 24**

Run: `node -v` (must be v24.x; use `nvm use` if not), then the full branch gate from Global Constraints.
Expected: exit 0.

- [ ] **Step 2: Android emulator sit-mock**

Run: `pnpm run demo:server` (background), `pnpm run demo:metro`, boot `bankhost-play`, `pnpm run demo:android`, then `maestro test examples/maestro/sit-mock.yaml`. Use the JDK 17 and `ANDROID_HOME` exports from `handoff.md`.
Expected: Maestro passes, including `Wire check OK (2/2)`. Record the result.

- [ ] **Step 3: iOS simulator sit-mock retry**

Run: `pnpm run demo:ios` (a clean rebuild), then the same Maestro flow on the iPhone 17 Pro simulator.
Expected: Pass. If it still fails at "Setup attest assertion failed", record **Fail** with the server log line. Open a follow-up note in the record. It does not block the Android path (C6 is waived for Android only).

- [ ] **Step 4: Real-mode server dry run without Google credentials**

Run `pnpm run preflight:android-device` with no `.env`. Expected: `preflight: failed` and a list of fixed messages, with no paths. Record it as evidence that the script runs on Node 24.

- [ ] **Step 5: Write `2026-12-15-simulators.md`**

Fill in the commit SHA (`git rev-parse --short HEAD`), Node version, and one row per step above. Point the gate doc's C6 link at the new record.
Run: `pnpm format:check && node scripts/docs-guard.mjs`. Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add docs/device-runs/2026-12-15-simulators.md docs/device-runs/android-pre-physical-gate.md
git commit -m "docs(device-runs): 2026-12-15 simulator re-gate on Node 24"
```

---

### Task 6: Security scan

No scanner such as gitleaks or semgrep is installed, so the scan uses the tools in the repo and a manual review of the branch diff. Fix every finding rated Critical or High on this branch. Record Medium and lower findings in the hand-back.

**Files:**
- Create: `docs/device-runs/2026-12-15-security-scan.md` (the results; no secret values, no local paths)

- [ ] **Step 1: Dependency audit**

Run: `pnpm audit --prod` and `pnpm audit`
Expected: no Critical or High advisory in a published package's production dependencies. Record each advisory with the package, severity and the dependency path. An advisory that affects only an example app or a dev dependency is a note, not a blocker.

- [ ] **Step 2: Secret scan of tracked files and the branch history**

Run:
```bash
git ls-files | grep -E '(^|/)\.env$' ; \
git log -p origin/main..HEAD | grep -nE 'BEGIN (RSA |EC )?PRIVATE KEY|"private_key"|gserviceaccount\.com|AIza[0-9A-Za-z_-]{35}|ghp_[0-9A-Za-z]{36}|npm_[0-9A-Za-z]{36}'
```
Expected: no output, except test fixtures with obviously fake values (such as `x@y.iam.gserviceaccount.com` in `preflight-android-device.test.mjs`). List each fixture hit as fake in the record.

- [ ] **Step 3: Output-redaction check**

Run: `pnpm test:scripts && pnpm --filter bank-server test`
Expected: PASS. The redaction tests from Task 1, Task 2 and Task 3 pass. Also read every `console.*` call in `scripts/preflight-android-device.mjs` and `examples/bank-server/src/`, and confirm that none prints an env value, a path, a URL, a request header or exception text from outside the code.

- [ ] **Step 4: Security review of the branch diff**

Review `git diff origin/main...HEAD` for these classes: secrets in output or files, unsafe file writes (the record directory, permissions `0o600`), dev-only routes reachable outside `isDevEnvironment`, trust-proxy misuse, and command injection in scripts (`spawnSync` with `shell`). Record each finding with file:line, severity and the fix or the reason for no fix.

- [ ] **Step 5: Write the record and commit**

Run: `pnpm format:check && node scripts/docs-guard.mjs`. Expected: exit 0.
```bash
git add docs/device-runs/2026-12-15-security-scan.md
git commit -m "docs(security): 2026-12-15 security scan of PR #30 branch"
```

- [ ] **Step 6: Hand back to the owner**

Report: the gate result, the simulator rows, the security scan results, and the CodeRabbit comment IDs that each commit addresses. Ask the owner whether to push, re-run the cancelled iOS CI job (`gh run rerun 49372297789 --failed`) and reply on the PR threads. Do none of these without that answer.

---

## Out of scope (owner)

- W2–W4: the Google Play developer account ($25 one-time), the GCP project and Play Integrity link, the service-account key, the upload keystore, the HTTPS tunnel.
- W5: PR #27 (`1.0.0-rc.1`) merge timing.
- The physical session itself (`2026-12-13-1.0-android-device-runs.md` Task 2 onward).
