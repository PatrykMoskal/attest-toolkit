# v1.0 Critical Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore a green `main` and fix the server-side security and correctness bugs that block real-device attestation (ROADMAP phases **P**, **S**, and the CI part of **E**).

**Architecture:** Each fix stays in the layer that owns the invariant.
- The hashing contract with `node-app-attest` lives in `attest-apple`.
- Body capture and parsing live in `attest-middleware-express`.
- Android binding checks live in `attest-google`.
- The rule that hard failures always deny lives in `attest-core` policy.

No new packages. The one new public option is `bodyLimitBytes`.

**Tech Stack:** TypeScript 5.7, pnpm 9.15 (hoisted `node-linker`), turbo 2, Vitest 2, Express 4.22, Zod 3, `node-app-attest` 2.2 (uses `cbor2`), `react-native-builder-bob` 0.40.

**Spec:** [ROADMAP.md](../../../ROADMAP.md) (review findings 1–6, 15 and items P1, P2, E1–E4, S1–S6). Normative contracts: [SPEC.md](../../../SPEC.md) §7.

## Global Constraints

- Reason codes are the SPEC §7.5 strings, exactly. Do not add new codes.
- `trusted` means the platform proof is valid and bound to this request. It is independent of policy (SPEC §7.5).
- The hash input is the raw request bytes. Never build a new JSON string to hash (SPEC §7.2).
- `PATH` includes the query string exactly as sent (SPEC §7.2). The server uses `req.originalUrl`.
- Node **≥ 24** (`node-app-attest@2.2.0` `engines`).
- Package scripts resolve CLIs from the repo-root `node_modules`. Follow the pattern in `scripts/run-tsup.mjs`.
- Test style follows `packages/attest-middleware-express/src/middleware.test.ts` (supertest + `MemoryAttestStore`).
- Work on a feature branch from `main`. PR title carries the roadmap IDs. CI triggers stay on `main`; PRs target `main`, not the GitHub default `master`.
- Do not change `attest-native` Swift or Kotlin code in this plan.

## Review Focus

1. **Query string and mount prefix:** a client signs `/api/transfer?amount=5`. The server must hash the same path when the route is under `app.use("/api", …)`. Test in Task 3.
2. **Real mode with a mock header:** `X-Attest-Mock-Verdict` sent to a `mode: "real"` server must never be trusted. Test in Task 1.
3. **Bodyless protected request:** `GET` or an empty `POST` through `attest()` must not hang and must hash zero bytes. Test in Task 4.
4. **Oversized body in many chunks:** a body over the limit must get `413`, and the handler must not run. Test in Task 4.
5. **Unverified traffic after the policy change:** `onUnverified("allow")` must still allow an `unverified` verdict, even though hard failures now deny. Test in Task 6.

---

### Task 1: Green the middleware package (P1, P2)

**Files:**
- Modify: `packages/attest-middleware-express/src/middleware.test.ts:5` (vitest import)
- Modify: `packages/attest-middleware-express/src/verify.ts` (`parseMockVerdict`, ~line 178)
- Test: `packages/attest-middleware-express/src/verify.test.ts`

**Interfaces:**
- Produces: `parseMockVerdict` returns a `Verdict` with `raw` set to `parsed.data.raw ?? null`. There are no public signature changes.

- [ ] **Step 1: Add `afterEach` to the vitest import in `middleware.test.ts`**

- [ ] **Step 2: Run the suite to see the real state**

Run: `pnpm --filter attest-middleware-express test`
Expected: `middleware.test.ts` loads. 7 tests run. Record any failures. If a test fails for a reason other than the import, fix it in this task before you continue.

- [ ] **Step 3: Write the Review Focus #2 test in `verify.test.ts`**

```ts
it("ignores X-Attest-Mock-Verdict in real mode", async () => {
  // store with nonce "n-real" and key "kid" (counter 0)
  // appleHooks.verifyAssertion = vi.fn().mockRejectedValue(new Error("bad"))
  // headers: platform ios, nonce, keyId kid, assertion base64("x"),
  //          mockVerdict = JSON.stringify({ trusted: true, platform: "ios", app: "genuine",
  //            device: "strong", risk: "low", reasons: [], raw: {} })
  // config.mode = "real"
  expect(verdict.trusted).toBe(false);
  expect(verdict.reasons).toContain("SIGNATURE_INVALID");
});
```

- [ ] **Step 4: Fix the DTS error in `parseMockVerdict`**

Return `{ ...parsed.data, raw: parsed.data.raw ?? null, platform }`.

- [ ] **Step 5: Verify**

Run: `pnpm --filter attest-middleware-express build && pnpm --filter attest-middleware-express typecheck && pnpm --filter attest-middleware-express test`
Expected: the build writes `dist/index.d.ts` with no `DTS Build error`. Typecheck is clean. All tests pass (9).

- [ ] **Step 6: Commit**

```bash
git add packages/attest-middleware-express/src
git commit -m "fix(P1,P2): load middleware test suite and fix mock verdict DTS build"
```

---

### Task 2: Root build, typecheck and test pass; CI is a real gate (E2, E1, E3, E4)

**Files:**
- Create: `scripts/run-bob.mjs`
- Modify: `packages/attest-native/package.json` (`build`, `test` scripts; `react-native-builder-bob.targets`)
- Modify: `package.json` (`engines.node`)
- Modify: `.github/workflows/ci.yml`
- Modify: `README.md` (Prerequisites line: "Node 24+")

**Interfaces:**
- Produces: `node ../../scripts/run-bob.mjs build`, the same contract as `run-tsup.mjs`. It looks for `node_modules/react-native-builder-bob/bin/bob` at the repo root.

- [ ] **Step 1: Confirm the failure**

Run: `pnpm build`
Expected: FAIL. `attest-native#build` reports `Cannot find module …/attest-native/node_modules/react-native-builder-bob/bin/bob`.

- [ ] **Step 2: Add `scripts/run-bob.mjs`**

Copy `run-tsup.mjs` and change the candidate to `node_modules/react-native-builder-bob/bin/bob` and the error text to `bob CLI not found`.

- [ ] **Step 3: Point `attest-native` at root tools**

Set these in `packages/attest-native/package.json`:
- `"build": "node ../../scripts/run-bob.mjs build"`
- `"test": "node ../../scripts/run-vitest.mjs run"`
- targets `[["module", { "esm": true }], ["typescript", { "tsc": "../../node_modules/typescript/bin/tsc" }]]`

The `tsc` option was verified locally: `bob` reports `Wrote definition files to lib/typescript`.

- [ ] **Step 4: Run the full root gate**

Run: `pnpm build && pnpm typecheck && pnpm test`
Expected: turbo reports every task successful and `Failed:` is absent. `attest-core` coverage passes its thresholds.

- [ ] **Step 5: Make CI match**

Changes:
- `.github/workflows/ci.yml`: `node-version: "24"`. Steps: `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm typecheck`, `pnpm test`, then the existing core-import and vector-count checks.
- Delete the `ios-hash` and `android-build` jobs. They always pass (`|| echo`, bare `echo`). They come back as real jobs in ROADMAP B5/C5.
- Root `package.json` `engines.node` becomes `">=24.0.0"`.
- README prerequisites say Node 24+.
- Keep the `branches: [main]` triggers.

- [ ] **Step 6: Commit**

```bash
git add scripts/run-bob.mjs packages/attest-native/package.json package.json .github/workflows/ci.yml README.md
git commit -m "build(E1-E4): root-resolved bob, Node 24, real CI gate"
```

---

### Task 3: iOS assertion verification against the real library (S1, S5)

**Files:**
- Create: `packages/attest-apple/src/testing/fake-device.ts` (test-only helper; not exported from `src/index.ts`)
- Create: `packages/attest-apple/src/node-app-attest.test.ts`
- Modify: `packages/attest-apple/src/verifier.ts` (`AppleVerifyHooks`, `verifyIosAssertion`, `createNodeAppAttestHooks`)
- Modify: `packages/attest-apple/package.json` (devDependency `"cbor2": "^2.4.1"`)
- Test: `packages/attest-middleware-express/src/verify.test.ts`

**Interfaces:**
- Produces two changes:
  - `AppleVerifyHooks.verifyAssertion` input is `{ assertion, payload, publicKey, bundleIdentifier, teamIdentifier }`. **`signCount` is removed.** `payload` is the canonical client-data bytes from `concatClientHashPayload(method, path, nonce, body)`, **not** the SHA-256.
  - `verifyIosAssertion` signature unchanged. It now returns `COUNTER_REGRESSED` (not `SIGNATURE_INVALID`) when the device counter ≤ the stored counter.
- Test helper:
  - `createFakeDevice(teamId: string, bundleId: string): { publicKeyPem: string; assert(clientDataHash: Uint8Array, counter: number): string /* base64 CBOR */ }`

- [ ] **Step 1: Write `createFakeDevice`**

It plays an iPhone's `generateAssertion`:
- Generate a P-256 key pair with `crypto.generateKeyPairSync("ec", { namedCurve: "P-256" })`. Export the public key as SPKI PEM.
- `authenticatorData` = `sha256("${teamId}.${bundleId}")` (32 bytes) ‖ flags `0x00` (1 byte) ‖ counter as 4-byte big-endian.
- `nonce` = `sha256(authenticatorData ‖ clientDataHash)`.
- `signature` = `createSign("SHA256").update(nonce).sign(privateKey)` (DER). This mirrors `verifyAssertion.js` step 3.
- Return `Buffer.from(cbor2.encode({ signature, authenticatorData })).toString("base64")`.

- [ ] **Step 2: Write the failing tests in `node-app-attest.test.ts`**

Use `createNodeAppAttestHooks()`, team `"TEAM123"`, bundle `"com.example.bank"`. `clientDataHash` = `computeClientHash("POST", "/transfer?amount=5", "n1", utf8('{"a":1}'))`, which is what iOS passes (`AttestModule.swift`).

```ts
it("accepts a genuine assertion", ...)          // stored 0, device counter 1
  // expect(result.ok).toBe(true); expect(result.nextCounter).toBe(1)
it("rejects a tampered body", ...)              // device signed '{"a":1}', server hashes '{"a":2}'
  // expect(result.ok).toBe(false); expect(result.reason).toBe("SIGNATURE_INVALID")
it("reports COUNTER_REGRESSED for a lower counter", ...)  // stored 5, device 3
  // expect(result.reason).toBe("COUNTER_REGRESSED")
it("reports COUNTER_REGRESSED for an equal counter", ...) // stored 5, device 5
it("rejects a different app id", ...)           // device built for "OTHER.com.example.bank"
  // expect(result.reason).toBe("SIGNATURE_INVALID")
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm --filter attest-apple test`
Expected:
- "accepts a genuine assertion" FAILS with reason `SIGNATURE_INVALID`. That is the double-hash bug.
- Both counter tests FAIL with `SIGNATURE_INVALID` instead of `COUNTER_REGRESSED`.

- [ ] **Step 4: Fix `verifier.ts`**

- `verifyIosAssertion` passes `concatClientHashPayload(...)` as `payload` and drops `computeClientHash`.
- Remove `signCount` from the hook input.
- `createNodeAppAttestHooks().verifyAssertion` calls the library with `signCount: 0`. The library then verifies the signature and app ID, and `verifyIosAssertion`'s existing `signCount <= storedCounter` check owns the regression reason. Add a one-line comment saying so.
- Update `verifier.test.ts` stubs if the type change requires it.

- [ ] **Step 5: Add the middleware hashing-contract test (Review Focus #1) in `verify.test.ts`**

Wire a real express app:
- `app.use("/api", router)`, where `router.post("/transfer", ...attest(deps, { policy }), handler)`.
- `appleHooks.verifyAssertion = vi.fn().mockResolvedValue({ signCount: 1 })`.
- `config.mode = "real"`.

Send `POST /api/transfer?amount=5` with body `'{"a":1}'` and valid nonce/key headers.

```ts
expect(res.status).toBe(200);
expect(hooks.verifyAssertion.mock.calls[0][0].payload).toEqual(
  concatClientHashPayload("POST", "/api/transfer?amount=5", nonce, utf8('{"a":1}')),
);
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm --filter attest-apple test && pnpm --filter attest-middleware-express test`
Expected: all pass.

- [ ] **Step 7: Commit**

```bash
git add packages/attest-apple packages/attest-middleware-express/src/verify.test.ts pnpm-lock.yaml
git commit -m "fix(S1,S5): pass canonical client data to node-app-attest; report COUNTER_REGRESSED"
```

---

### Task 4: Body handling owned by the middleware (S2, S3)

**Files:**
- Modify: `packages/attest-middleware-express/src/middleware.ts` (`createAttestRouter` POST route, `rawBodyCapture`, `attest`, `AttestOptions`)
- Test: `packages/attest-middleware-express/src/middleware.test.ts`

**Interfaces:**
- Produces:
  - `rawBodyCapture(options?: { limitBytes?: number }): RequestHandler`, default `limitBytes` = `102_400`. This is the same 100 KB default as `express.json`.
  - `AttestOptions` becomes `{ policy: PolicyConfig; bodyLimitBytes?: number }`. `attest()` forwards `bodyLimitBytes` to `rawBodyCapture`.
  - `POST /attest` parses its own JSON with `express.json({ limit: "64kb" })` on the route.

- [ ] **Step 1: Write the failing tests**

```ts
it("POST /attest works without an app-level JSON parser", ...)
  // putNonce("n1"); stub verifyAttestation → { publicKey: "pk", environment: "production" }
  // expect(res.status).toBe(204); expect(await store.getKey("kid")).not.toBeNull()
it("POST /attest works behind a global express.json()", ...)      // same, app.use(express.json()) first → 204
it("protected route behind global express.json() denies instead of hanging", ...)
  // app.use(express.json()); POST /transfer via ...attest(); supertest .timeout(2000)
  // expect(res.status).toBe(403); expect(res.body.reasons).toContain("HASH_MISMATCH")
it("returns 413 when the body exceeds bodyLimitBytes", ...)        // Review Focus #4
  // attest(deps, { policy, bodyLimitBytes: 16 }); body = "x".repeat(64)
  // expect(res.status).toBe(413); expect(res.body.error).toBe("payload_too_large"); handler not hit
it("handles a bodyless GET protected route", ...)                  // Review Focus #3
  // mock mode, GET /balance via ...attest(); expect(res.status).toBe(200)
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter attest-middleware-express test`
Expected:
- No-parser `POST /attest` returns 400.
- The global-parser protected route times out (`ECONNABORTED`).
- The 413 test returns 200.

- [ ] **Step 3: Implement**

- Add `express.json({ limit: "64kb" })` as route middleware on `router.post("/attest", …)`. It skips work if a global parser already ran.
- `rawBodyCapture`: if `req.readableEnded`, call `next()` at once. `attestMiddleware` then denies with `HASH_MISMATCH`, which is existing behavior.
- Count bytes. On overflow, stop collecting, respond `413 { error: "payload_too_large" }` once, and never call `next`.
- Guard so `next` runs at most once.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm --filter attest-middleware-express test`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add packages/attest-middleware-express/src
git commit -m "fix(S2,S3): router parses its own JSON; raw body capture never hangs and is size-limited"
```

---

### Task 5: Android token binding checks (S4)

**Files:**
- Modify: `packages/attest-google/src/verifier.ts:103-106`
- Test: `packages/attest-google/src/verifier.test.ts`

**Interfaces:**
- Produces: `verifyAndroidToken` signature unchanged. `APP_UNRECOGNIZED` is now added when `appIntegrity.packageName` **or** `requestDetails.requestPackageName` is missing or differs from `config.packageName`.

- [ ] **Step 1: Write the failing tests**

Build on the existing `hooksOk` payload. Add `requestDetails.requestPackageName: "com.example.bank"` to it, and keep the existing positive test passing.

```ts
it("rejects a token without appIntegrity.packageName", ...)
  // expect(r.ok).toBe(false); expect(r.verdict.reasons).toContain("APP_UNRECOGNIZED"); expect(r.verdict.trusted).toBe(false)
it("rejects a token without requestDetails.requestPackageName", ...)   // same expectations
it("rejects a token for another requestPackageName", ...)              // "com.evil.app" → same
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter attest-google test`
Expected: all three new tests FAIL with `ok: true`.

- [ ] **Step 3: Replace the `pkg && pkg !== …` check with a strict equality check on both fields**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm --filter attest-google test`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/attest-google/src
git commit -m "fix(S4): require matching package name in appIntegrity and requestDetails"
```

---

### Task 6: Hard failures always deny (S6)

**Files:**
- Modify: `packages/attest-core/src/policy.ts` (`evaluatePolicy`; remove the dead `requirements.trusted === true && !verdict.trusted` branch)
- Test: `packages/attest-core/src/policy.test.ts`
- Modify: `docs/adr/0007-declarative-policy.md`, `SPEC.md` §7.7 (one paragraph each)

**Interfaces:**
- Produces: `evaluatePolicy(verdict, config): PolicyAction`, signature unchanged. Precedence:
  1. Any reason in the hard set → `"deny"`.
  2. `device === "unverified"` → `onUnverified`.
  3. `!trusted` → `onFail`.
  4. Requirements → `onFail`, otherwise `"allow"`.
- Hard set, kept as a module-private constant: `NONCE_UNKNOWN`, `NONCE_REUSED`, `NONCE_EXPIRED`, `HASH_MISMATCH`, `SIGNATURE_INVALID`, `COUNTER_REGRESSED`, `KEY_UNKNOWN`, `TOKEN_EXPIRED`, `ENVIRONMENT_MISMATCH`.
- Soft, so `onFail` still applies: `APP_UNRECOGNIZED`, `DEVICE_INTEGRITY_LOW`. `UNSUPPORTED_DEVICE` goes through the unverified path.

- [ ] **Step 1: Write the failing tests**

```ts
it.each([
  "NONCE_UNKNOWN", "NONCE_REUSED", "NONCE_EXPIRED", "HASH_MISMATCH", "SIGNATURE_INVALID",
  "COUNTER_REGRESSED", "KEY_UNKNOWN", "TOKEN_EXPIRED", "ENVIRONMENT_MISMATCH",
])("denies %s even when onFail is step-up", (reason) => {
  // policy = require({}).onUnverified("allow").onFail("step-up").build()
  expect(evaluatePolicy({ ...failed, reasons: [reason] }, policy)).toBe("deny");
});
it("still steps up DEVICE_INTEGRITY_LOW when onFail is step-up", ...)  // expect "step-up"
it("still allows unverified when onUnverified is allow", ...)        // Review Focus #5: unverifiedVerdict() → "allow"
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter attest-core test`
Expected: the 9 `it.each` cases FAIL with `"step-up"`.

- [ ] **Step 3: Implement the precedence above in `evaluatePolicy`**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm --filter attest-core test && pnpm --filter attest-middleware-express test`
Expected: all pass. Core coverage thresholds still pass.

- [ ] **Step 5: Document**

- ADR-0007 Decision: add "Proof failures (the hard set) always deny; `onFail` covers only integrity-level failures."
- SPEC §7.7: add the same sentence under the example.

- [ ] **Step 6: Commit**

```bash
git add packages/attest-core/src docs/adr/0007-declarative-policy.md SPEC.md
git commit -m "fix(S6): proof failures always deny regardless of onFail"
```

---

### Task 7: Final gate and roadmap update

**Files:**
- Modify: `ROADMAP.md` (confidence table, findings 1–6 and 15)

- [ ] **Step 1: Run the clean-checkout gate**

Run: `pnpm install --frozen-lockfile && pnpm build && pnpm typecheck && pnpm test`
Expected: every turbo task succeeds.

- [ ] **Step 2: Update `ROADMAP.md`**

- Mark P1, P2, E1–E4 and S1–S6 done, with the commit SHAs.
- Re-score rows 4, 5, 11, 14, 15, 17 and 18. Base each new score on the tests above, not on intent.
- Rows 14 and 17 stay below 90 until A5–A8 and E5 land.

- [ ] **Step 3: Commit**

```bash
git add ROADMAP.md
git commit -m "docs: update roadmap after critical fixes"
```
