# Contributing

## Set up

You need Node 24 or later and pnpm 9.

```bash
pnpm install
pnpm build
```

## Check your change

CI runs these commands. Run them before you open a pull request:

```bash
pnpm lint && pnpm format:check
pnpm build && pnpm typecheck && pnpm test && pnpm test:scripts
node scripts/docs-guard.mjs
```

The Redis integration tests are skipped unless `REDIS_URL` is set:

```bash
REDIS_URL=redis://localhost:6379 pnpm --filter @attest-toolkit/store-redis test
```

To build a fresh React Native app with the packed native package, run `pnpm build`, then `pnpm smoke:fresh-app 0.89.1 android` (or `ios`).

## Rules

- **The contract is frozen.** [SPEC.md](./SPEC.md) section 7 describes the public API. A change to an export or a behaviour in it must update SPEC.md and the `api-surface.test.ts` of the package. Open an issue first.
- **Changesets.** Run `pnpm changeset` for each change to a published package. For tests, docs or tooling only, run `pnpm changeset --empty`.
- **Request hash.** The TypeScript, Swift and Kotlin versions must agree. If you change one, change all three and add a vector to `test-vectors/hashing.json`.
- **Tests first.** A bug fix needs a test that fails without the fix.
- **No secrets.** Do not commit `.env` files, credentials, tokens, a Team ID or recorded device data that was not reviewed.

## Help with a device run

No complete run on a physical phone is recorded yet. If you have an iPhone and a paid Apple Developer Program membership, follow the [iOS device run](./docs/device-runs/ios-device-run.md) and open a **Device run** issue.

## Security problems

Do not open an issue. See [SECURITY.md](./SECURITY.md).
