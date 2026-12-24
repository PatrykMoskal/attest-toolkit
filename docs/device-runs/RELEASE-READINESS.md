# 1.0.0 release readiness (checklist)

Do **not** run these until device evidence and C8 review are satisfied. Details: [RELEASING.md](../../RELEASING.md), [ROADMAP.md](../../ROADMAP.md).

## Before GA

- [ ] Repeat the [Go/No-Go](./android-pre-physical-gate.md#gono-go) on the commit under test, with a current LAN address in `BANK_API_URL`.
- [ ] Android milestone 5 run recorded (`docs/device-runs/*-android-*.md`).
- [ ] `test-vectors/devices/android-token.json` committed; `pnpm --filter @attest-toolkit/google test` includes fixture tests (not skipped).
- [ ] iOS milestone 5 and iOS B6 ([`ios-device-run.md`](./ios-device-run.md)).
- [ ] Definition of 1.0 items **5–7** covered by run records (item 5 requires an iPhone; the lowered counter in item 7 is proven by the recorded iOS fixture).
- [ ] No open **Critical** or **Important** findings (`docs/superpowers/plans/2026-12-11-ga-review-findings.md`, spec_1.0 C8).

## Versioning (before device runs)

- [ ] **W5:** Merge the open **Version Packages (rc)** PR, so that run records cite `1.0.0-rc.1` on npm.

## Publish 1.0.0 (roadmap steps 5–7)

- [ ] Trusted publishers configured for all seven packages on npm.
- [ ] Delete repository secret `NPM_TOKEN` after trusted publishers work.
- [ ] `pnpm changeset pre exit`, merge Version PR, verify install from npm.