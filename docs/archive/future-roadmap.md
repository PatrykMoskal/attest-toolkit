# Future roadmap

> Archived 2026-12-11: superseded by [ROADMAP.md](../../ROADMAP.md) and `spec_1.0.md`. Kept for history; not current.

> Living plan for **attest-toolkit** as an **open-source integration library** for React Native teams.  
> Integrators wire hooks, config, and deployment; the repo provides contracts, reference implementations, and server packages—not a turnkey attestation product.  
> Normative contracts stay in [SPEC.md](../../SPEC.md); architecture snapshot in [architecture.md](../architecture.md).

**Last updated:** 2026-12-01

---

## Goals

1. **Stable cross-platform contracts** — hashing, headers, `Verdict`, policy, `AttestStore`.
2. **Composable server packages** — Express middleware + optional Redis; Apple/Google via hooks.
3. **Reference RN client** — enough to copy patterns; **mock mode** works out of the box for dev/SIT.
4. **Honest v0.x scope** — document what is reference/stub vs production-grade in integrators’ hands.

## Non-goals (v1 roadmap)

- Hosted attestation SaaS or managed keys.
- Expo config plugin (SPEC “later”).
- Fastify/Hono middleware (SPEC “later”).
- Edge/Supabase adapter (SPEC “later”).
- “Drop in and forget” with zero server or Apple/Google setup.

---

## Current status (snapshot)

| Area | State |
|------|--------|
| `@attest-toolkit/core` | Types, hashing, policy, challenge, schemas, prod guardrails |
| `@attest-toolkit/store-memory` | Nonce + key + CAS; concurrency tests |
| `@attest-toolkit/store-redis` | Lua scripts + store implementation |
| `@attest-toolkit/apple` / `@attest-toolkit/google` | Verify/decode adapters + hook factories |
| `@attest-toolkit/middleware-express` | Challenge, `POST /attest`, protected routes, mock path |
| `examples/bank-server` + `bank-host` | **Mock** transfer demo |
| `@attest-toolkit/native` | Mock + partial iOS signing; **Android real path stub**; bridge modules (TurboModule planned) |
| Docs | SPEC, ADRs, threat model, hashing spec, architecture |

---

## Priority tiers

Work is ordered **P0 → P3**. Each item lists **acceptance criteria** so contributors know when it is done.

### P0 — Library trust (before npm “0.1.0”)

| ID | Work | Acceptance criteria |
|----|------|---------------------|
| P0.1 | **iOS counter rule (K10)** | `advanceCounter(keyId, next)` stores `next` only when `next > stored` (atomic in each store). It returns `false` only when the key is missing, and verify maps that to `KEY_UNKNOWN`. A sign count that is not greater than the stored counter gives `COUNTER_REGRESSED` from `verifyIosAssertion` (`@attest-toolkit/apple/src/verifier.ts`), before the store is called. Tests: missing key → `KEY_UNKNOWN`; equal or lower sign count → `COUNTER_REGRESSED`; two parallel valid assertions both succeed (K10). |
| P0.2 | **OSS hygiene** | `LICENSE` (MIT) at repo root; README **v0.1 scope** table (what works in mock vs what integrators must finish). |
| P0.3 | **Clean clone CI parity** | `pnpm install && pnpm build && pnpm test` passes on a fresh checkout (fix Vitest/hoisting if needed). CI runs the same. |
| P0.4 | **Clarify public API surface** | Document or hide `packages/attest-native/src/http.ts` and experimental endpoints; `AttestClient` matches SPEC §7.1 in README. |

### P1 — Integrator experience (reference server + docs)

| ID | Work | Acceptance criteria |
|----|------|---------------------|
| P1.1 | **Real-mode wiring guide** | New doc (e.g. `docs/integration-guide.md`) or extended `examples/bank-server`: show `createNodeAppAttestHooks()`, Play decode hooks, env var names, middleware order (`rawBodyCapture` before body parsers). |
| P1.2 | **Example server branches** | `bank-server` supports `ATTEST_MODE=real` with hooks when Apple/Google env is set; falls back to mock when not. Comments explain required credentials. |
| P1.3 | **Middleware integration checklist** | Document: nonce TTL, store choice, rate limiter replacement, policy examples (deny unverified, step-up). |
| P1.4 | **Link roadmap from README** | README points to this file and integration guide. |

### P2 — Client reference (`@attest-toolkit/native`)

Specs align with SPEC §7.1 and §11 milestones 2–3. Real attestation remains **optional** for consumers who implement their own native layer; this package should still be a **credible reference**.

#### P2.iOS

| ID | Work | Acceptance criteria |
|----|------|---------------------|
| P2.iOS.1 | **Key attestation + registration** | After `generateKey`, client performs `attestKey` flow and `POST /attest` with `{ keyId, attestation, nonce }` using a dedicated registration nonce (document challenge usage). Server `204` and subsequent `signRequest` yields `KEY_UNKNOWN` only when server wiped. |
| P2.iOS.2 | **Hashing vectors in Swift** | XCTest or SwiftPM target runs `test-vectors/hashing.json` (same as Kotlin JUnit); CI job runs it (replace placeholder `ios-hash` workflow). |
| P2.iOS.3 | **KEY_UNKNOWN recovery** | One automatic re-attest + single retry inside native `signRequest` (or exported wrapper), per ADR-0009: delete Keychain key, re-register, retry. No reliance on undefined `health-key-unknown` unless that endpoint is specified and implemented. |
| P2.iOS.4 | **TurboModule (optional v0.2)** | Codegen spec + New Architecture module; keep `NativeModules` fallback until deprecated. |

#### P2.Android

| ID | Work | Acceptance criteria |
|----|------|---------------------|
| P2.A.1 | **Play Integrity client** | Use `StandardIntegrityManager` (or current Google guidance); `androidCloudProjectNumber` from `configure` is required in real mode. Token includes `requestHash` = base64(SHA-256 per hashing spec). |
| P2.A.2 | **Provider lifecycle** | `attest()` warms provider; handle `INTEGRITY_TOKEN_PROVIDER_INVALID` with one re-prepare + retry (SPEC §7.1). |
| P2.A.3 | **Remove placeholder token** | No `INTEGRITY_TOKEN_PLACEHOLDER` in real mode; mock mode unchanged. |
| P2.A.4 | **Device test note** | README documents Play Console + GCP linking; example package name matches server config. |

#### P2.Shared (client)

| ID | Work | Acceptance criteria |
|----|------|---------------------|
| P2.S.1 | **Vitest** | Replace `placeholder.test.ts` with tests for `bodyToBase64` / hashing parity vs `@attest-toolkit/core` vectors where feasible in JS. |
| P2.S.2 | **Release compile guard** | Document or implement mock-mode compile-out for release builds (SPEC D12 / ADR-0012). |

### P3 — Hardening & release polish (SPEC milestone 4–6)

| ID | Work | Acceptance criteria |
|----|------|---------------------|
| P3.1 | **Redis store concurrency** | Vitest (or integration test with Redis) mirrors memory store 100-way nonce/CAS tests. |
| P3.2 | **Recorded fixtures** | Redacted real iOS attestation/assertion and Android tokens in `test-vectors/` or package fixtures; server unit tests decode/verify offline. |
| P3.3 | **Rate limits** | Document production rate-limit strategy; optional Redis-backed limiter for challenge + re-attest (ADR D9). |
| P3.4 | **Demo UX** | `bank-host` verdict panel shows allow / step-up / deny paths in mock mode (SPEC milestone 5). |
| P3.5 | **`@attest-toolkit/core` coverage** | ≥90% coverage gate in CI (SPEC §10). |
| P3.6 | **npm publish** | Changesets release for all public packages; version compatibility matrix in README (Node 24+ for default Apple hooks). |
| P3.7 | **E2E (manual gate)** | Maestro (or documented manual script) for mock SIT in CI; real-device checklist before semver minors that touch native code. |

---

## Milestone mapping (SPEC §11)

| SPEC milestone | Roadmap items | Notes |
|----------------|---------------|--------|
| 1 Core | Mostly **done** | Maintain vectors + no `node:` in core |
| 2 iOS E2E | P2.iOS.*, P0.1, P1.* | Real iPhone `trusted: true` is **integrator-validated** + reference client |
| 3 Android | P2.A.*, P1.* | Real device + `HASH_MISMATCH` test |
| 4 Hardening | P0.1, P3.1–P3.3, P2.iOS.3 | Redis, recovery, guardrails |
| 5 Demo | P3.4, P1.2 | Use `bank-host` |
| 6 Release | P0.2, P0.3, P3.6, P3.7 | License, npm, blog draft optional |

---

## API stability policy (proposed)

| Surface | v0.1 | v1.0 target |
|---------|------|-------------|
| Hashing algorithm + header names | Frozen | Frozen |
| `Verdict`, `ReasonCode`, `AttestStore` | Minor tweaks allowed | Frozen |
| `AttestClient` method signatures | Minor tweaks allowed | Frozen |
| Express middleware options | May add fields | Stable with deprecations |
| Native module bridge/Turbo name `Attest` | Stable | Stable |

Breaking changes only via Changeset **major** and ADR when they affect normative contracts.

---

## Human prerequisites (unchanged from SPEC §12)

Before claiming **P2.iOS** or **P2.A** done on real hardware:

- Apple Developer + App Attest capability; TestFlight build for UAT.
- Google Cloud + Play Integrity + linked Play Console app.
- Physical iPhone and Android device.
- Node 24+ recommended where `createNodeAppAttestHooks()` is used.

---

## Suggested execution order

```mermaid
flowchart TD
  P0[P0 Library trust] --> P1[P1 Integrator docs + example]
  P1 --> P2i[P2 iOS reference client]
  P1 --> P2a[P2 Android reference client]
  P2i --> P3[P3 Hardening + npm release]
  P2a --> P3
```

Parallel tracks: **server/packages** (P0, P1, P3.1) can proceed while **native** (P2) needs Apple/Google accounts.

---

## Open decisions

| Topic | Options | Default for v0.1 |
|-------|---------|---------------------|
| KEY_UNKNOWN probe | Implement `GET /attest/key-status` vs infer from failed verify only | Retry on first `KEY_UNKNOWN` from protected route without extra endpoint |
| TurboModule timing | v0.1 bridge-only vs v0.2 Codegen | Ship v0.1 with bridge; track Turbo in P2.iOS.4 |

---

## How to use this doc

1. Pick a **tier** (P0 first for publish).
2. Open a PR with the **ID** in the title (e.g. `P0.1: fail verify on CAS miss`).
3. Update **Current status** when an item’s acceptance criteria are met.
4. Keep [SPEC.md](../../SPEC.md) in sync when normative behavior changes.