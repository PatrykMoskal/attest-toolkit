# PR #15 CodeRabbit Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the CodeRabbit findings on PR #15 (`feature/1.0-docs-examples`) that hold against the code. One finding is fixed by documenting the behavior instead of changing the code it names.

**Architecture:** The plan has three tasks.
- Task 1 fixes the example code: bank-server Redis handling and the bank-host setup files. It is the only task with new tests.
- Task 2 fixes the snippets, guides and package READMEs that a user copies.
- Task 3 corrects ADR and ROADMAP wording so it matches the code.

**Tech Stack:** pnpm 9.15, Vitest 2, supertest, Express 4.21, ioredis 5, Node 24.

**Spec:** the CodeRabbit review of PR #15 (run `ddc1c374`, commit 1481c87). It has 4 inline findings, 26 in the review body and 3 in the summary. The binding authority is the code, not the review: each fix states what the code does.

## Global Constraints

- Work in `.worktrees/feature-1.0-docs-examples`, on branch `feature/1.0-docs-examples`.
- Package names are still the unscoped `attest-*` names on this branch. The rename lives on the stacked PR #16.
- Do not change package `src/` code. Every finding against a package is a documentation fix.
- **Snippets:** a snippet change also changes each copy embedded in a doc:
  - `client-quickstart.tsx` is copied in `README.md` and `packages/attest-native/README.md`;
  - `trust-proxy.ts` is copied in `docs/integration.md:62-75`;
  - `production-config.ts` is copied in `docs/integration.md` and `packages/attest-google/README.md`.
- **Links in package READMEs:** use `https://github.com/PatrykMoskal/attest-toolkit/blob/main/<path>`. A relative path leaves the npm package.
- **Gate:** `pnpm install --frozen-lockfile && pnpm lint && pnpm format:check && pnpm turbo run build typecheck test`, and `pnpm changeset status --since=origin/main` exits 0.
- **Concision:** a 35-line direct fix beats a 350-line abstraction. Reviewers treat avoidable abstraction as Important.
- **Commit trailer:** `Co-Authored-By: <model that wrote the commit> <noreply@anthropic.com>`.

## Rulings in this plan

- **R-a:** ADR 0014's finding (unsupported `Content-Encoding` on `POST /attest` gives an HTML 415) is fixed in the ADR, not in code. The router keeps body-parser errors on purpose. Two middleware tests pin this: "keeps body-parser 400 for invalid JSON" and "keeps body-parser 413". The ADR names the exception: parser errors on `POST /attest` (400, 413, 415) come from the host's error handler.
- **R-b:** The README quickstart keeps one client snippet. It gets a placeholder `androidCloudProjectNumber`, and `configure` moves out of `transfer()` into a one-time `setupAttest()`. The server quickstart stays iOS-only, with one comment line that points to the Google configuration in `docs/integration.md`.
- **R-c:** No CodeRabbit finding is skipped as a nitpick. Every one names behavior that a reader of these docs would act on, and every fix is a few lines.

## Review Focus

1. **Redis that accepts connections and never replies:** `/attest/challenge` answers 503 within the command deadline. It must not hang. Test: Task 1, Step 1.
2. **`close()` while Redis is reconnecting:** the client stops reconnecting. Test: Task 1, Step 1.
3. **A snippet that type-checks but throws at construction**, as `trust-proxy.ts` does today. Test: Task 2, Step 2 runs the router-constructing snippets on Node.
4. **A copy-paste of the client quickstart on Android in real mode:** it does not reject with `E_NOT_CONFIGURED` for a missing project number. Check: Task 2's grep that every copy has `androidCloudProjectNumber`.
5. **Production logging:** no copied sample logs the raw `err` object from `onError`. Check: Task 2's grep.

---

### Task 1: bank-server Redis deadline and cleanup; bank-host setup files

**Files:**
- Modify:
  - `examples/bank-server/src/app.ts:53-58` and `:84-86`
  - `scripts/ensure-bank-deps.mjs:8-12`
  - `examples/bank-host/.env.example:3`
- Test: `examples/bank-server/src/app.test.ts`

**Interfaces:**
- `createBankServer(env)` keeps its signature. `close(): Promise<void>` must resolve and leave no reconnecting client.

- [ ] **Step 1: Write the failing tests** in `app.test.ts`:
  - **`"answers 503 when Redis accepts connections but never replies"`**
    - Start a `net.createServer` on port 0. On the first data chunk, reply `"$9\r\nloading:0\r\n"` to the `INFO` ready check. After that, never write again.
    - Set `REDIS_URL=redis://127.0.0.1:<port>` and wait for the ready state: poll `GET /health`, or wait about 100 ms.
    - Assert that `GET /attest/challenge?purpose=assert` returns status 503 within 5 s. Set the Vitest timeout to 8000.
  - **`"close() stops a Redis client that is still reconnecting"`**
    - Use the existing refused-port setup and spy on `Redis.prototype.disconnect`.
    - After `await server.close()`, expect the spy to have been called.
- [ ] **Step 2: Run** `pnpm --filter bank-server exec vitest run`. Expected: the first test fails, by timing out or by an assertion on the hang. The second fails because `disconnect` is never called.
- [ ] **Step 3: Implement.**
  - Add `commandTimeout: 2000` to the Redis options.
  - `close()` becomes: `if (redis?.status === "ready") await redis.quit().catch(() => redis.disconnect()); else redis?.disconnect();`
  - In `ensure-bank-deps.mjs`, add `packages/attest-apple/dist/index.js`, `packages/attest-google/dist/index.js` and `packages/attest-store-redis/dist/index.js` to `required`.
  - In `.env.example`, set `BANK_API_URL=` to empty. Keep the default-URL comment. `config.ts:11` already uses `||`, so an empty value falls back to the platform default.
- [ ] **Step 4: Run** the same command, then the gate. Expected: PASS.
- [ ] **Step 5: Commit.** `fix(examples): Redis command deadline and cleanup in bank-server; bank-host env defaults`

### Task 2: Snippets, guides and package READMEs

**Files:**
- Modify:
  - `docs/snippets/client-quickstart.tsx`, `server-quickstart.ts`, `trust-proxy.ts`, `redis-multi-instance.ts`, `production-config.ts`, `custom-decoder.ts`
  - `docs/integration.md`
  - `README.md`
  - `packages/attest-native/README.md`, `attest-google/README.md`, `attest-store-redis/README.md`, `attest-store-memory/README.md`

**Fixes** (each one is a CodeRabbit finding):
1. **`client-quickstart.tsx` (R-b).**
   - `export async function setupAttest()` calls `configure` once, with `androidCloudProjectNumber: "123456789012"`. A comment says to replace it with your Google Cloud project number, which Android real mode requires.
   - `transfer()` calls only `attestFetch`.
   - Update both README copies.
2. **`server-quickstart.ts`:** add one comment saying that Android needs `config.google` and `googleHooks`, and point it to `docs/integration.md`.
3. **`trust-proxy.ts`:** import `createNodeAppAttestHooks` from `attest-apple` and pass `appleHooks: createNodeAppAttestHooks()`. Without it, `createAttestRouter` throws "mode=real needs at least one platform verifier". Update the copy in `integration.md`.
4. **`redis-multi-instance.ts`:** add `trustProxy: 1` with the comment `// behind one load balancer; see trust-proxy`.
5. **`production-config.ts`:**
   - `onError` logs only `ctx.stage` and `ctx.cause`, never `err`, because `err` can carry tokens.
   - Above `trustProxy: 1`, add one comment: set it only when every request arrives through exactly one proxy that overwrites `X-Forwarded-For`.
   - Update every copy.
6. **`custom-decoder.ts`:**
   - Add `declare function isDecoderOutage(e: unknown): boolean;`.
   - The catch wraps only outages in `AttestDependencyError` and rethrows everything else unchanged, because a token rejection must stay a plain `Error`, which means a deny.
7. **`integration.md`, global parser section:** with a global parser plus `attestRawBodyVerify`, the route's `bodyLimitBytes` and body timeout do not apply (`body.ts:66-70`). Set the limit and deadline on the global parser, or upstream.
8. **`attest-native/README.md:73`:** the guarantee covers `AttestError` only. A `fetch()` failure after signing reaches the caller unchanged, without `AttestError.code` and without URL scrubbing. Handle both.
9. **`attest-store-redis/README.md:13`:** describe the real commands.
   - First run `grep -n "multi\|exec\|eval\|\.get\|\.del\|hget\|hdel" packages/attest-store-redis/src/*.ts` and list what it finds: the Lua scripts, `putNonce`'s `MULTI`/`EXEC`, and the direct commands that `getKey` and `deleteKey` use.
   - Replace the relative links at `:33` with repository URLs.
10. **`attest-store-memory/README.md:35-37`:** replace the relative links with repository URLs.

- [ ] **Step 1: Apply fixes 1–10.**
- [ ] **Step 2: Run the snippets that construct a router**, so a construction error shows (Review Focus 3).
  - Run: `cd docs/snippets && for f in trust-proxy production-config; do GOOGLE_APPLICATION_CREDENTIALS_JSON='{"client_email":"a@b.c","private_key":"x"}' node --experimental-strip-types -e "await import('./$f.ts')" || echo "FAIL $f"; done`.
  - Expected: no `FAIL` line. A `production-config` failure that comes only from the fake credentials is acceptable if it is not a `TypeError` from `createAttestRouter`; record it in the report.
  - The snippets still type-check through the gate.
- [ ] **Step 3: Check the copies.**
  - Run: `grep -c androidCloudProjectNumber README.md packages/attest-native/README.md docs/snippets/client-quickstart.tsx`. Expected: each count ≥ 1.
  - Run: `grep -rn "ctx.cause, err" docs README.md packages/*/README.md`. Expected: no output.
  - Run: `grep -rn "](\.\./\.\./\|](\.\./docs\|](\.\./SPEC" packages/*/README.md`. Expected: no output.
- [ ] **Step 4: Run the gate.** Expected: PASS.
- [ ] **Step 5: Commit.** `docs: fix quickstarts, proxy and decoder snippets, and package README links per review`

### Task 3: ADR and ROADMAP wording

**Files:**
- Modify: `docs/adr/0005`, `0006`, `0007`, `0009`, `0010`, `0014`, `0015`, `0019`, `0020`, and `ROADMAP.md:~118`

**Fixes** (state each as what the code does; check against the cited file before writing):
1. **0005:** native code serializes signing, not delivery. A direct `signRequest` caller must serialize each complete sign-and-send operation, as `attestFetch` does. Otherwise a later counter can arrive first, and the server answers `COUNTER_REGRESSED`.
2. **0006:**
   - On success, Apple's `raw` is `{ environment }` (`attest-apple/src/verifier.ts:224`). Google's `raw` is the decoded payload. `raw` can be `null` on failure.
   - Remove the claim that `raw` holds the untouched platform payload for audit.
3. **0007:**
   - Line 33: "a proof that fails with a hard reason is always 403". Use the term the ADR defines.
   - Add the exception: `KEY_UNKNOWN` answers 401 `attest_key_unknown` (`responses.ts:41-46`).
4. **0009:** a direct `signRequest` returns `E_KEY_INVALID` without recovery. The caller resets the key, attests and retries. Only `attestFetch` does this automatically.
5. **0010:**
   - Lines 19–20: requests carry a proof, except on the unverified path (Android without Play services) and in mock mode. Link ADR 0008.
   - Line 30: link the client call order (`configure` → `attest` → requests) in `packages/attest-native/README.md`, not the server guide.
6. **0014 (R-a):** parser errors on `POST /attest` (invalid JSON 400, oversize 413, unsupported `Content-Encoding` 415) are left to the host's Express error handler, so they do not use the JSON envelope.
7. **0015:**
   - Remove the edge-decompression recommendation. The client hashes the bytes it sends, so clients must send uncompressed bodies.
   - Match `docs/integration.md:52-56`.
8. **0019:** a `Uint8Array` or `ArrayBuffer` body must not change until the request settles. If it does, signing and sending see different bytes.
9. **0020:** add two exceptions:
   - an iOS hook error saying "development environment is not allowed" maps to `ENVIRONMENT_MISMATCH` (403), with no `onError`;
   - a Google response with no payload is a plain `Error` mapped to `SIGNATURE_INVALID`, not a 503.

   Check both in `attest-apple/src/verifier.ts` and `attest-google/src/google-api.ts` first.
10. **ROADMAP.md, score table:** replace the blocker IDs D1, P1 and S1 with the task IDs that `spec_1.0.md` and `spec_1.0.vol2.md` actually define. Grep both files for the blocker topic (Redis store, packaging, signing).

- [ ] **Step 1: Apply fixes 1–10.** For each claim the ADR now makes, record the source line that proves it in the report.
- [ ] **Step 2: Run** `pnpm format:check`, then the gate. Expected: PASS.
- [ ] **Step 3: Commit.** `docs(adr): align ADR wording with code per review`

---

**After the plan:** PR #16 (`feature/1.0-packaging`) is stacked on this branch. Rebasing it onto these commits will conflict where the rename touched the same snippets and READMEs. Resolve each conflict by keeping the new text with the scoped names. Pushing the result is a force-push, so it needs the owner's approval.
