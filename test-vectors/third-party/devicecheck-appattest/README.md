# Third-party iPhone sample

`ios-14.4.json` holds a genuine App Attest attestation and one assertion from the same key, made on a physical iPhone with iOS 14.4 in the development environment.

- **Source:** [veehaitch/devicecheck-appattest](https://github.com/veehaitch/devicecheck-appattest), `src/test/resources/ios-14.4.yaml` at commit `cb26211f63c1e2e7949deafe2efdf352daca27fa`.
- **License:** Apache-2.0, see [`LICENSE`](./LICENSE). The rest of this repository is MIT.
- **Changes:** converted from YAML to JSON, fields renamed, receipts and derived fields left out. The proofs are unchanged.

**What it proves:** `@attest-toolkit/apple` accepts genuine Apple proofs and rejects changed ones.

**What it does not prove:** it comes from another app, so it says nothing about `@attest-toolkit/native`, app signing or our request-hash format. It has no validation category, so that check is not covered. Our own recordings belong in [`../../devices`](../../devices/README.md).

Test: `packages/attest-apple/src/genuine-sample.test.ts`.
