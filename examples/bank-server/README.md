# bank-server

Fake-bank API for the bank-host demo.

## Start from repo root

- **Mock / simulators:** `pnpm run demo:server` (sets `ATTEST_MODE=mock`; do not use for Android milestone 5).
- **Real attestation:** copy `examples/bank-server/.env` from `.env.example`, then:

```bash
pnpm run preflight:android-device   # or preflight:ios-device
pnpm run demo:server:real
```

`demo:server:real` builds the workspace packages when they are missing, then loads `.env` via `node --env-file`. It does not set `ATTEST_ALLOW_MOCK`.

- `ATTEST_RECORD_DIR` must be an absolute path to an existing directory. In real mode the server refuses to start if it cannot write there.
- Shell variables override `.env`. Do not export server keys in your shell; preflight rejects them.
- The startup line shows the effective state, for example `attest mode=real, trust proxy=1, recording=on`.
- **No-cost sideload path:** set `DEMO_ALLOW_SIDELOAD=1` in `.env`. Development only (`NODE_ENV` development, test or sit; the server refuses to start otherwise). The server then omits the `app: genuine` requirement for Android verdicts only (iOS keeps it); the startup line ends with `app=any`. Use with `pnpm run preflight:android-device -- --sideload`.
