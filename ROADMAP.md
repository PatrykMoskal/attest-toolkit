# Roadmap to version 1.0

Work required before the first stable public release of attest-toolkit.

- **Normative contract:** [SPEC.md](./SPEC.md)
- **Architecture / threat model:** [docs/architecture.md](./docs/architecture.md), [docs/threat-model.md](./docs/threat-model.md)
- **Release process:** [RELEASING.md](./RELEASING.md)
- **Review date:** 2026-12-11, against `main` at `7c3f90f` (findings in `docs/superpowers/plans/2026-12-11-ga-review-findings.md`)

**1.0.0 is on hold.** The current target is a release candidate that needs no more code work before the device sessions. Do **not** publish **1.0.0** until every feature below scores **90 or above** and the device runs are recorded.

---

## Status

`1.0.0-rc.1` is published to npm with provenance (2026-12-26). The repo is in changesets `rc` pre mode. `main` builds, type-checks and tests green in CI.

**Next:** the Android device session. The iOS session is on hold (see below). The findings M4, M6, M10, M13, M14 and M15 of the review are closed.

**Android:** device prep is merged. Complete [`docs/device-runs/android-pre-physical-gate.md`](./docs/device-runs/android-pre-physical-gate.md) (Go/No-Go + owner W2–W4) before the physical milestone 5 session. Full **1.0.0** still needs a physical **iPhone** for Definition items 5 and parts of 7 (`KEY_UNKNOWN` / reinstall rows).

### Scores (review 2026-12-11, updated 2026-12-26)

**At or above 90 in the review:** hashing, challenge and nonce, memory store, middleware, unverified clients, observability, CI.

**Now at or above 90, because the review findings that held them back are closed:** Redis, policy, rate limiting, packaging, docs, JS bindings, mock and guardrails.

No Critical or Important finding is open. Android `UNEVALUATED` without a package name stays a deny by decision (SPEC §7.5).

**Need device runs (estimate without a device):**

| Feature | Score |
|---------|------:|
| iOS registration | ~88 |
| iOS assertion | ~88 |
| Android verify | ~86 |
| `KEY_UNKNOWN` recovery | ~88 |
| iOS client | ~85 |
| iOS signing | ~85 |
| Android client | ~82 |
| Examples | ~85 |

These are estimates. Android rows stay unverified until the physical session. **iOS** rows stay unverified until the iPhone session in [`docs/device-runs/ios-device-run.md`](./docs/device-runs/ios-device-run.md). That session is **on hold**: App Attest needs a paid Apple Developer Program membership ([capability table](https://developer.apple.com/help/account/reference/supported-capabilities-ios)). A volunteer with a membership can run it. Until then the project stays on `1.0.0-rc`. The simulator gate is in the newest `docs/device-runs/*-simulators.md`.

### Open GA items

Device work, in order:

0. **Device prep:** done. See `docs/superpowers/plans/2026-12-12-1.0-device-prep.md`, its Part 2 (`docs/superpowers/plans/2026-12-12-1.0-device-prep-part2.md`), and `docs/device-runs/`.
1. **B6 fixtures:** **Android** — record on phone, promote `test-vectors/devices/android-token.json`, unskip `fixtures.test.ts` in `@attest-toolkit/google`. **iOS** — tests are ready and skipped until the files are recorded ([`ios-device-run.md`](./docs/device-runs/ios-device-run.md)). A [third-party iPhone sample](./test-vectors/third-party/devicecheck-appattest/README.md) already proves the verifier on genuine Apple proofs, but it does not replace our own recording.
2. **Milestone 5:** **Android** — physical run sheet in `examples/bank-host/README.md` (Play build + debug wire check); **iPhone** — [`ios-device-run.md`](./docs/device-runs/ios-device-run.md).
3. **A8 real token:** satisfied when Android milestone 5 **Send transfer 200** on a Play build is recorded.
4. **`KEY_UNKNOWN` (server forgot key):** iOS-only row in the run sheet; see [`ios-device-run.md`](./docs/device-runs/ios-device-run.md). Android: n/a.

Before the next publish:

5. Set trusted publishers on npm for each package.
6. **Done (2026-12-26):** delete the `NPM_TOKEN` secret.

After the device work:

7. When no Critical or Important findings are open (spec_1.0 C8): `pnpm changeset pre exit` and publish 1.0.0.

Steps for 5 to 7 are in [RELEASING.md](./RELEASING.md).

---

## Definition of version 1.0

A **release candidate** satisfies items 1, 3, 4, 8 and 9. Every score that needs no device is 90 or more, and no Critical or Important finding is open.

**1.0.0** (on hold) satisfies **all** items, with recorded runs on both platforms:

1. Root `pnpm install && pnpm build && pnpm typecheck && pnpm test` passes on a clean checkout and in CI.
2. Every feature in the scores above is ≥ 90, device rows confirmed by a recorded run.
3. Public packages install from npm under the chosen scope.
4. Mock app: challenge → sign → protected route succeeds on a simulator.
5. Real iPhone: `POST /attest` registers the key, then `trusted: true` on a protected route.
6. Real Android phone: `trusted: true` on a protected route with a real Play Integrity token.
7. Replayed nonce → `NONCE_REUSED` and **deny**. Lowered counter → `COUNTER_REGRESSED` (proven by the recorded iOS fixture; the run sheet has no button for it). Tampered body → `HASH_MISMATCH`.
8. A production server config with `mode: mock` fails to start.
9. SPEC §7 public types are frozen after 1.0.0.

---

## Out of scope for 1.0

From SPEC: Expo config plugin, Fastify/Hono middleware, Postgres store, edge runtime adapter, a policy DSL beyond allow / step-up / deny.
