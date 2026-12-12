# PR #26 CodeRabbit Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the 13 CodeRabbit comments on PR #26 (feature/1.0-ga). The fixes cover 1 code defect, 1 test gap and 11 docs or demo inaccuracies. Each was checked against the code on 2026-12-12.

**Architecture:** All work is on branch `feature/1.0-ga` and is pushed to PR #26. There are no API changes. Task 1 changes `attestFetch` internals, Task 2 changes one test file, and Task 3 changes docs and the demo.

**Tech Stack:** TS strict ESM, Vitest 2, jest (bank-host), Maestro YAML, Markdown.

**Spec:** `SPEC.md` (§7.1 attestFetch, §7.7 policy, §7.12 exported API). The comments are listed in the triage below.

## Triage

None of the 13 comments is a pure nitpick, so every one is fixed.

| # | Comment (file:line) | Verdict | Task |
|---|---|---|---|
| 1 | `attestFetch.ts:128`: the caller-abort listener is never removed after a successful request, so it leaks on a long-lived signal | Valid. The code defect. | 1 |
| 2 | `native/api-surface.test.ts:7`: no type-export check | Valid. This was our own deferred minor. O-I5 wants all packages covered. | 2 |
| 3 | `native/api-surface.test.ts:11`: the test checks src, not the built entry. SPEC.md:398 says built. | Valid. `turbo test` now depends on `build`, so `lib/` exists when the test runs. | 2 |
| 4 | `ADR 0013:32`: "untrusted verdicts deny" leaves out the unverified exception | Valid | 3 |
| 5 | `architecture.md:311`: "fixture coverage" overstates it, because B6 device fixtures are pending | Valid | 3 |
| 6 | `docs/archive/future-roadmap.md:7,177`: links broke when the file moved | Valid | 3 |
| 7 | `integration.md:63`: a path rewrite gives `SIGNATURE_INVALID` on iOS, not `HASH_MISMATCH` | Valid (apple verifier.ts:168-184) | 3 |
| 8 | `bank-host/README.md:85`: Android Replay's first send is 428 on a sideloaded build | Valid | 3 |
| 9 | `attestErrors.ts:27`: `E_TIMEOUT` → `retry` contradicts the native README's advice for non-idempotent requests | Valid | 3 |
| 10 | `maestro/sit-mock.yaml:7`: asserts a static heading, not the transfer result | Valid | 3 |
| 11 | `redis-store.ts:59`: a rolling upgrade from rc.0 mixes nonce layouts, giving `NONCE_UNKNOWN` | Valid. Fixed in the docs with a stop-the-world cutover; no interop code. | 3 |
| 12 | `redis-store.ts:63`: untagged pre-rc.0 key records left behind by the rc.0 copy step get read again | Valid, though low exposure: no pre-rc.0 version was published to npm. Fixed in the docs with a cleanup line. | 3 |
| 13 | `ROADMAP.md:52`: the C8 pre-exit step has lost the gate "no open Critical/Important findings" | Valid | 3 |

## Global Constraints

- Gate: `pnpm lint && pnpm format:check && pnpm build && pnpm typecheck && pnpm test && node scripts/pack-smoke.mjs && node scripts/docs-guard.mjs`. Bank-host: `pnpm --filter bank-host test`.
- Keep the code concise. A 35-line solution beats a 350-line abstraction.
- No new dependencies, and no new exports. The api-surface snapshots must not change.
- Docs follow the repo's prose style. The docs-guard must still pass, so do not write the literal `{attest}` in READMEs or docs. Use "the rc.0 hash-tagged keys".
- Add a changeset only for published-package behaviour: Task 1 gets `.changeset/pr26-abort-listener.md`, a patch for `@attest-toolkit/native`.
- Commit trailer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Never use bare `git stash`. Do not push.

## Review Focus

- A caller signal shared across many sequential `attestFetch` calls must not accumulate abort listeners. The Task 1 test covers this.
- A caller abort during the body read must still reject `res.text()` on runtimes that stream the body. The Task 1 test keeps this.
- On timeout, the error must still be `E_TIMEOUT`, not the caller's abort reason, when both signals are composed. The existing tests must stay green.
- The native snapshot must fail on an added type-only export. Prove this in Task 2.
- The run sheet and upgrade docs must match the code paths. The reviewer re-traces rows 7, 8 and 11.

---

### Task 1: Abort-listener leak in attestFetch

**Files:**
- Modify: `packages/attest-native/src/attestFetch.ts` (`sendOnce`, around lines 90-135)
- Test: `packages/attest-native/src/attestFetch.test.ts`
- Create: `.changeset/pr26-abort-listener.md`

**Interfaces:**
- Consumes: the current `sendOnce`: a `controller`, the `onCallerAbort` listener, `keepListener`, and a timer in a `try/finally`.
- Produces: no signature change.

Decision: compose the signals with `AbortSignal.any([callerSignal, timeoutController.signal])` when `typeof AbortSignal.any === "function"`. That covers Node 18.17+, modern browsers and newer Hermes, and attaches no listener of ours. Where `AbortSignal.any` is missing, keep the listener but always remove it in `finally`, so `keepListener` goes away. RN's `fetch` (whatwg-fetch over XHR) resolves only after the whole body has arrived, so removing the listener after the headers loses no abort coverage there. Write that as a one-line comment. The timeout path still rejects `E_TIMEOUT` and aborts the timeout controller.

- [ ] **Step 1: Write the failing test** `"a shared caller signal does not accumulate abort listeners"`
  - Create one `AbortController`. Spy on `ac.signal.addEventListener` and `removeEventListener`, and run 5 successful `attestFetch` calls with `{ signal: ac.signal }`.
  - Assert that every listener `attestFetch` added was removed: `added - removed === 0`, counting only calls with type `"abort"`. Where `AbortSignal.any` is used, both counts are 0, which also passes. The test fails on the current code, which adds 5 listeners and removes 0.
  - Keep the existing test "abort while reading the body rejects res.text()". It must stay green. In Node (vitest), `AbortSignal.any` exists, so the body stays abortable.
- [ ] **Step 2: Run it and confirm it fails:** `pnpm --filter @attest-toolkit/native exec vitest run src/attestFetch.test.ts -t "accumulate"`. Expected: FAIL (5 added, 0 removed).
- [ ] **Step 3: Implement the decision above in `sendOnce`.**
- [ ] **Step 4: Run** `pnpm --filter @attest-toolkit/native test`. Expected: all tests pass, including the timeout, the timeout/abort race, the body-abort test and the M12 queued-abort test.
- [ ] **Step 5: Changeset.** `.changeset/pr26-abort-listener.md`, a patch for `@attest-toolkit/native`: "`attestFetch` no longer keeps an abort listener on a caller's signal after a request completes."
- [ ] **Step 6: Commit** with the message `fix(native): no abort-listener leak on shared caller signals`.

### Task 2: Native API snapshot uses the built entry and checks types

**Files:**
- Modify: `packages/attest-native/src/api-surface.test.ts`
- Modify: `SPEC.md` §7.12 intro, only if its wording about native differs from what the test now does.

**Interfaces:**
- Consumes: `lib/module/index.js` and `lib/typescript/index.d.ts`, both produced by `bob build`. turbo `test` depends on `build` (from GA Task 4).
- Produces: nothing new.

Decision:
- Runtime: keep `vi.mock("react-native", …)` and import `../lib/module/index.js`. `vi.mock` applies to the whole module graph.
- Types: use the TypeScript compiler API, since `typescript` is already a devDependency. Call `ts.createProgram(["lib/typescript/index.d.ts"])`, then `checker.getExportsOfModule(checker.getSymbolAtLocation(sourceFile)!)`, and map the symbols to sorted names. Resolve the path with `new URL(..., import.meta.url)`.
- Delete the two comments that say types and the built entry are not checked.

- [ ] **Step 1: Write the type-export test** `"declares exactly the documented names, types included"`. Its expected array must contain the current runtime names plus every exported type from `src/index.tsx`. Read them from the built d.ts once, check them against SPEC §7.12's native table, and paste them as a literal sorted array.
- [ ] **Step 2: Prove it fails.** Temporarily add `export type DebugInternal = string;` to `src/index.tsx`, then run `pnpm --filter @attest-toolkit/native build && pnpm --filter @attest-toolkit/native exec vitest run src/api-surface.test.ts`. Expected: FAIL listing `DebugInternal`. Remove the line and rebuild.
- [ ] **Step 3: Switch the runtime test to `../lib/module/index.js`.** Run it. Expected: PASS with the same 4 names (`AttestClient`, `AttestError`, `default`, `toAttestError`). If the built entry needs RN globals beyond the existing mock, extend the mock minimally and say so in the report.
- [ ] **Step 4: Full gate.** Expected: green.
- [ ] **Step 5: Commit** with the message `test(native): snapshot the built entry and its type exports`.

### Task 3: Docs and demo accuracy

**Files:**
- `docs/adr/0013-hard-reason-precedence.md:29-31`
- `docs/architecture.md:311`
- `docs/archive/future-roadmap.md:7,177`
- `docs/integration.md:63`
- `examples/bank-host/README.md` (Replay row, around line 85)
- `examples/bank-host/src/attestErrors.ts` (the `E_TIMEOUT` case) and `examples/bank-host/__tests__/attestErrors.test.ts:9`
- `examples/maestro/sit-mock.yaml`
- `.changeset/ga-i4.md`, `packages/attest-store-redis/README.md:32`, `docs/integration.md:123`
- `ROADMAP.md` (step 7)

**Interfaces:** none.

- [ ] **Step 1: bank-host test first.** In `attestErrors.test.ts`, change the `E_TIMEOUT` row to `'stop'`. Run `pnpm --filter bank-host test -- attestErrors`. Expected: FAIL.
- [ ] **Step 2: `attestErrors.ts`.** Change `E_TIMEOUT` to return `{ action: 'stop', message: 'The request timed out and its outcome is unknown. Check your balance before sending it again.' }`. Rerun the test. Expected: PASS.
- [ ] **Step 3: Maestro.** In `sit-mock.yaml`, replace the final assertion so that after `tapOn: "Setup attest"` there is `- assertVisible: ".*and attested\\..*"`, and after `tapOn: "Send transfer"` there is `- assertVisible: ".*Transfer HTTP 200.*"`. Maestro matches regex on the full text. Check that both strings exist in `App.tsx`: the setup log is `Configured ... and attested.`, and line 52 is `Transfer HTTP ${res.status}`.
- [ ] **Step 4: Docs edits.** One sentence each, unless stated otherwise:
  - **ADR 0013:** "untrusted verdicts deny whatever their reasons" becomes "untrusted verdicts other than `device: "unverified"` deny whatever their reasons; unverified ones get `onUnverified`".
  - **architecture.md:311:** replace "unit and fixture coverage" with "unit coverage with synthetic hooks; recorded device fixtures (B6) are pending".
  - **future-roadmap.md:** line 7 links become `../../SPEC.md` and `../architecture.md`. The line 177 link becomes `../../SPEC.md`.
  - **integration.md:63:** "...changes the signed request, so it gets 403: `HASH_MISMATCH` on Android, `SIGNATURE_INVALID` on iOS."
  - **bank-host README, Replay row, Android cell:** "First send: as Send transfer (200 on a Play-installed build, 428 on a sideloaded debug build). The second is 403, `attest_denied`, `["NONCE_REUSED"]`." The second send stays deny because the first already used the nonce.
  - **Redis cutover:** add a short paragraph to `.changeset/ga-i4.md`, and one line each to the store-redis README and integration.md:123. The text must say:
    - Upgrading from rc.0 needs a stop-the-world cutover. Stop or drain every rc.0 instance before starting rc.1, because the two layouts can't read each other's nonces: a mixed fleet gives 403 `NONCE_UNKNOWN`.
    - Before starting rc.1, delete any untagged `<prefix>key:*` records left from before rc.0 (the rc.0 migration copied them and may have kept the originals), as well as the rc.0 hash-tagged keys.
  - **ROADMAP step 7:** prefix it with "When no Critical or Important findings are open (spec_1.0 C8):".
- [ ] **Step 5: Gate,** plus bank-host jest and the docs-guard. Expected: green.
- [ ] **Step 6: Commit** with the message `docs: CodeRabbit PR #26 accuracy fixes (ADR 0013, run sheet, Redis cutover, links)`.

### After all tasks

- [ ] Reply on each CodeRabbit thread with the fixing commit, then resolve it. This is an outward action, so ask the user before posting.
- [ ] Push `feature/1.0-ga` to PR #26. Ask the user first.
