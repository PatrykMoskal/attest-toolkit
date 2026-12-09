# PR #10 CodeRabbit Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix or answer each of the 11 CodeRabbit findings on PR #10 (`feature/1.0-vol2-part-a`), so the PR can merge.

**Architecture:** Two tasks change code in `attest-google`: cancel the decode at the deadline, and declare the dependency correctly. Two tasks change only docs: operator upgrade and rollback notes, and corrections to the planning documents (`spec_1.0.vol2.md` B1 and C7, `spec_1.0.md`, `docs/future-roadmap.md`). The planning-doc fixes must land now. B1 and C7 are not implemented yet, and their executors would copy the defects as written.

**Tech Stack:** TypeScript (strict, ESM), Node 24, Vitest 2, pnpm 9.15, `@googleapis/playintegrity` (googleapis-common, gaxios 7, google-auth-library 10.5).

**Spec:** `SPEC.md` §7 (frozen contract; §7.2 K8 PATH rule), `spec_1.0.md` (K8, K10), `spec_1.0.vol2.md` (the plan under correction). Every behaviour or doc change to the contract updates `SPEC.md` in the same commit.

**Branch:** work on `feature/1.0-vol2-part-a` in `.worktrees/feature-1.0-vol2-part-a`. Push to the same branch, so PR #10 updates.

## Finding → task map

| # | CodeRabbit finding (location) | Severity | Task | Disposition |
|---|---|---|---|---|
| F1 | Quiesce writes before copying Redis records (`.changeset/v1-vol2.md:17`) | Major | 3 | Fix (docs) |
| F2 | Rollback after cutover uses stale counters (review body) | Minor | 3 | Fix (docs) |
| F3 | Per-keyId register budget can be spent by a caller who knows the keyId (review body) | Minor | 3 | Ruling: accept and document |
| F4 | Declare `@googleapis/playintegrity` in bank-server; bound peer range (`examples/bank-server/package.json:16`) | Minor | 2 | Fix |
| F5 | Stop network work when the decode deadline expires (`google-api.ts:145-148`) | Minor | 1 | Fix (abort the decode); ruling on the OAuth POST |
| F6 | Counter criterion contradicts K10 (`docs/future-roadmap.md:51`) | Minor | 4 | Fix |
| F7 | Root-relative input loses the base URL prefix (`spec_1.0.vol2.md:332`) | Major | 4 | Fix (plan text) |
| F8 | GET/HEAD must not send a body (`spec_1.0.vol2.md:334`) | Major | 4 | Fix (plan text) |
| F9 | Object spread drops `Headers` / array `HeadersInit` (`spec_1.0.vol2.md:334`) | Major | 4 | Fix (plan text) |
| F10 | K8 test vector cannot pass: `URL` keeps `a/b` in the query (`spec_1.0.vol2.md:340`) | Minor | 4 | Fix (plan text) |
| F11 | First prerelease is `1.0.0-rc.0`, not `rc.1` (`spec_1.0.vol2.md:629,638,639,664`, `spec_1.0.md:364`) | Minor | 4 | Fix |

Each finding was checked against the code before the plan was written. F7 and F10 were reproduced with Node 24: `new URL("/pay/café x?to=a/b&n=1", "https://api.example.com/v1/")` gives PATH `/pay/caf%C3%A9%20x?to=a/b&n=1`. The `/v1` is gone and `a/b` is not encoded.

## Global Constraints

- `SPEC.md` §7 is the contract. A change to documented behaviour updates `SPEC.md` in the same commit.
- K8: "PATH is the request target as sent: percent-encoded path plus `?query` … Never decode or re-encode it." The `encoded-path-query` vector in `test-vectors/hashing.json` has `path` `/pay/caf%C3%A9%20x?to=a%2Fb&n=1`. Do not change the vector.
- K10: "The store accepts `next > stored`. It does not check `expectedMax`." `advanceCounter` returns `false` only when the key is missing, and verify maps that to `KEY_UNKNOWN` (`verify.ts:140-142`).
- R8: dependency failures throw `AttestDependencyError`, which gives 503 `attest_unavailable`. A Play Integrity 400 is a token rejection (SIGNATURE_INVALID).
- Changeset: amend `.changeset/v1-vol2.md`. Do not add a new changeset file.
- Commit trailer: `Co-Authored-By: <model that wrote the commit> <noreply@anthropic.com>`.
- Do not touch the uncommitted files in the main checkout (`/Users/patrykmoskal/attest-toolkit`).
- Gate after each code task: `pnpm install --frozen-lockfile` (or `pnpm install` when the task changes dependencies, then commit the lockfile), then `pnpm turbo run build typecheck test`.

## Review Focus

1. **The decode resolves just before the deadline.** The response must be used, and the signal must not be aborted afterwards in a way that throws. Test in Task 1.
2. **The client rejects with an `AbortError` after the deadline.** The caller must still get the timeout `AttestDependencyError` (503), never SIGNATURE_INVALID. The race has already settled, but the abort rejection must not become an unhandled rejection. Test in Task 1.
3. **`@googleapis/playintegrity` 28.x shape drift.** The adapter's `PlayIntegrityClientLike` must still type-check against the newest allowed major. Typecheck in Task 2.
4. **bank-server in real Android mode after a clean `pnpm install`** must load the decoder without the "install it" error. Check in Task 2.
5. **Planning-doc consistency.** After Task 4, every rc version string and every `attestFetch` algorithm line in `spec_1.0.vol2.md` agrees with its own test list. Grep in Task 4.

---

### Task 1: Cancel the Play Integrity decode at the deadline (F5)

**Files:**
- Modify: `packages/attest-google/src/google-api.ts` (`PlayIntegrityClientLike`, `decodeToken`, lines 8-15 and 134-170)
- Test: `packages/attest-google/src/google-api.test.ts`

**Interfaces:**
- Produces: the second parameter of `PlayIntegrityClientLike.v1.decodeIntegrityToken` becomes `o: { timeout: number; signal: AbortSignal }`. googleapis method options are gaxios options, and gaxios passes `signal` to `fetch`.

- [ ] **Step 1: Write the failing tests** in `google-api.test.ts`, next to the existing "a hung client is bounded by timeoutMs" test. Use the same fake-timer style.

```ts
it("aborts the decode request when the deadline expires", async () => {
  // fake client records o.signal and returns a promise that never settles
  // timeoutMs: 50, advance timers by 50
  await expect(p).rejects.toBeInstanceOf(AttestDependencyError);
  expect(seenSignal?.aborted).toBe(true);
});
it("a decode that completes in time is not aborted", async () => {
  // fake client resolves { data: { tokenPayloadExternal: payload } } at once
  expect(await hooks.decodeToken("t")).toEqual(payload);
  expect(seenSignal?.aborted).toBe(false);
});
it("a client that rejects with AbortError after the deadline still gives the timeout AttestDependencyError", async () => {
  // fake client: rejects with Object.assign(new Error("aborted"), { name: "AbortError" }) when its signal fires
  await expect(p).rejects.toThrow(/timed out after 50 ms/);
});
```

- [ ] **Step 2: Run** `pnpm --filter attest-google test`. Expected: FAIL. `seenSignal` is undefined.
- [ ] **Step 3: Implement.** In `decodeToken`, create one `AbortController` per call. The timeout callback calls `controller.abort()` and then rejects with the existing timeout `AttestDependencyError`. Pass `{ timeout: timeoutMs, signal: controller.signal }` to the client. Clear the timer in `finally`, as today. Do not abort on the success path. Update the JSDoc on `createGoogleApiDecodeHooks` to say that the request is aborted at the deadline.
- [ ] **Step 4: Run** `pnpm --filter attest-google test && pnpm --filter attest-google typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `fix(A8): abort the Play Integrity decode at the deadline`. Add one line to the A8 bullet of `.changeset/v1-vol2.md`: "the decode request is aborted at the deadline."

**Ruling (F5, OAuth leg):** the OAuth token POST inside google-auth-library is not bounded here. The abort signal is enough to stop a late token from starting the decode request: an aborted signal makes `fetch` reject before it sends. That covers CodeRabbit's quota concern. The token POST that is still running ends on its own and fills the token cache for the next call. If this is wrong, a stalled OAuth endpoint holds one socket per cold start until the OS times it out. Bounding it would need google-auth-library transporter options, which are out of scope here.

---

### Task 2: Declare the Play Integrity peer correctly (F4)

**Files:**
- Modify: `packages/attest-google/package.json` (peer range; new devDependency)
- Modify: `examples/bank-server/package.json` (dependency)
- Modify: `pnpm-lock.yaml`
- Test: `packages/attest-google/src/google-api.test.ts` (type-only assertion, checked by `typecheck`; `tsconfig.json` includes `src`, so test files are type-checked)

**Interfaces:**
- Consumes: Task 1's `PlayIntegrityClientLike` (with `signal`).

- [ ] **Step 1: Change the ranges.**
  - `attest-google` `peerDependencies["@googleapis/playintegrity"]`: `">=18 <29"`. This bounds the range to the majors that exist today (the newest is 28.1.0) and keeps 18 working for current users.
  - Add `devDependencies["@googleapis/playintegrity"]: "^28.1.0"`.
  - `bank-server` `dependencies["@googleapis/playintegrity"]: "^28.1.0"`.
- [ ] **Step 2: Add the shape assertion** to `google-api.test.ts`:

```ts
import { playintegrity, auth } from "@googleapis/playintegrity";
it("the real client matches PlayIntegrityClientLike (type-level)", () => {
  const make = (): PlayIntegrityClientLike => playintegrity({ version: "v1", auth: new auth.GoogleAuth({}) });
  expect(typeof make).toBe("function"); // never called: no network, no credentials
});
```

- [ ] **Step 3: Run** `pnpm install`, then `pnpm --filter attest-google typecheck && pnpm --filter attest-google test`. Expected: PASS. If 28.x does not fit `PlayIntegrityClientLike`, fix the adapter's structural type. Do not cast. Record the difference in the commit body.
- [ ] **Step 4: Check Review Focus 4.** `pnpm --filter bank-server build`, then `node -e "import('@googleapis/playintegrity').then(()=>console.log('ok'))"` from `examples/bank-server`. Expected: `ok`.
- [ ] **Step 5: Gate and commit.** `pnpm turbo run build typecheck test`. Commit with the lockfile: `fix(A8): bound the playintegrity peer range; bank-server declares it`. In the changeset A8 bullet, change "(optional peer @googleapis/playintegrity" to "(optional peer @googleapis/playintegrity >=18 <29; install it yourself".

---

### Task 3: Operator notes: Redis cutover, rollback, keyId budget (F1, F2, F3)

**Files:**
- Modify: `.changeset/v1-vol2.md` (M3 Redis bullet; M3 rate-limiting bullet)
- Modify: `SPEC.md` (the Redis key-layout note: grep `key:\*`; the rate-limit paragraph at about line 188)

- [ ] **Step 1: Replace the Redis migration clause** in both files with this procedure, in this order:
  1. Stop or drain every old-version worker, so that nothing writes `<prefix>key:*` or `<prefix>nonce:*`.
  2. Copy `<prefix>key:*` to `<prefix>{attest}:key:*`, keeping each TTL (`DUMP`/`RESTORE` with `PTTL`, or `COPY` on Redis ≥ 6.2). Nonces are not copied. A challenge issued before the cutover fails with "unknown", and the client fetches a new challenge.
  3. Start the new version.
  4. Rollback: do not run the old version against the old records once the new version has accepted an assertion. Their counters are stale, and keys registered after the cutover are missing. To roll back, re-register devices, or copy `{attest}:key:*` back the other way with the same quiesce step. Delete the old-layout keys after the rollback window.
- [ ] **Step 2: Add the keyId-budget note (F3)** after "The per-`keyId` limit runs after the body is validated." in `SPEC.md`: "The keyId budget is charged before proof of ownership, so a caller who knows a keyId can use up its hourly budget. This is accepted: a keyId is the hash of a key that only the device holds until it registers, the per-IP limit runs first, and a client that gets 429 recovers with `resetKey()` and a fresh key (and keyId)."
- [ ] **Step 3: Check.** `grep -n "quiesce\|drain\|Rollback\|charged before" SPEC.md .changeset/v1-vol2.md` lists the new text in both files where expected. `pnpm turbo run build typecheck test` still passes (docs only).
- [ ] **Step 4: Commit.** `docs(M3): Redis cutover and rollback procedure; keyId budget note`.

**Ruling (F3):** accept and document, with no code change. The alternatives are both worse:
- Charging only failed registrations lets an attacker spend the budget the same way.
- Keying the budget on `(keyId, ip)` drops the "many IPs, one keyId" protection that the limit exists for.

If this is wrong, a party who has a victim's keyId (from logs or a breach) can delay that device's registration by up to one hour per budget window. The device's recovery path (B4 `resetKey`) makes a new keyId, so it is not locked out.

---

### Task 4: Planning-doc corrections (F6–F11)

**Files:**
- Modify: `spec_1.0.vol2.md` (B1 Interfaces and algorithm, about lines 326-341; C7 heading and steps, lines 629, 638, 639; wave table line 664)
- Modify: `spec_1.0.md` (line 364)
- Modify: `docs/future-roadmap.md` (P0.1, line 51)

- [ ] **Step 1: B1 algorithm step 1 (F7).** Replace the URL rule with:
  - an absolute `URL`, or a string with a scheme, is used as-is
  - a string that starts with `/` becomes `new URL(baseUrl + input)`, so the prefix is kept
  - any other string becomes `new URL(input, baseUrl + "/")`

  PATH = `url.pathname + url.search` (K8), unchanged. Send exactly `url.href`, so the bytes signed are the bytes sent.
- [ ] **Step 2: B1 algorithm step 1, body (F8).** Add:
  - for `GET` and `HEAD`, sign the empty bytes and leave `body` out of the `fetch` init
  - a non-empty body on `GET` or `HEAD` rejects with `E_UNSUPPORTED` before anything is signed or sent
- [ ] **Step 3: B1 algorithm step 3, headers (F9).** Replace the spread with: `const h = new Headers(init.headers); for (const [k, v] of Object.entries(attestHeaders)) h.set(k, v); fetch(url.href, { ...init, headers: h, body })`. Here `body` is the signed bytes, or omitted per Step 2.
- [ ] **Step 4: B1 test list (F8, F9, F10).**
  - Change the K8 vector test's input to `"/pay/café x?to=a%2Fb&n=1"`. Its expected PATH stays `/pay/caf%C3%A9%20x?to=a%2Fb&n=1` (the `encoded-path-query` vector). The comment says: "the query is sent as the caller encoded it (K8: never re-encode)".
  - Change Review Focus 5 (line 71) to the same input.
  - Add these tests:

```ts
it("GET signs empty bytes and sends no body", ...);                 // fetch init has no body key
it("GET with a non-empty body rejects E_UNSUPPORTED and sends nothing", ...);
it.each(["Headers", "array", "record"])("caller headers given as %s are kept beside the attest headers", ...);
it("an absolute URL input is used as-is", ...);
```

- [ ] **Step 5: rc version (F11).** Replace `1.0.0-rc.1` with `1.0.0-rc.0` at `spec_1.0.vol2.md` lines 629, 638, 639 and 664, and at `spec_1.0.md` line 364. Under C7 Step 3 add: "The first version after `changeset pre enter rc` is `rc.0`."
- [ ] **Step 6: Roadmap P0.1 (F6).**
  - Title: **iOS counter rule (K10)**.
  - Criterion: "`advanceCounter(keyId, next)` stores `next` only when `next > stored` (atomic in each store). It returns `false` only when the key is missing, and verify maps that to `KEY_UNKNOWN`. A sign count that is not greater than the stored counter gives `COUNTER_REGRESSED` from `verifyIosAssertion` (`attest-apple/src/verifier.ts`), before the store is called. Tests: missing key → `KEY_UNKNOWN`; equal or lower sign count → `COUNTER_REGRESSED`; two parallel valid assertions both succeed (K10)."
- [ ] **Step 7: Check.** Each command must print nothing:
  - `grep -n "rc\.1" spec_1.0.vol2.md spec_1.0.md`
  - `grep -n "\.\.\.init.headers" spec_1.0.vol2.md`
  - `grep -n "to=a/b" spec_1.0.vol2.md`
- [ ] **Step 8: Commit.** `docs(plan): fix attestFetch algorithm, rc.0 versioning, K10 roadmap criterion`.

---

## After all tasks

- [ ] Final gate: `pnpm install --frozen-lockfile && pnpm turbo run build typecheck test`, then push `feature/1.0-vol2-part-a`.
- [ ] Update the PR #10 description: add Rulings F3 and F5 to the "Rulings" section.
- [ ] Replies to the CodeRabbit threads are optional and outward-facing. Post them only if the owner asks.
