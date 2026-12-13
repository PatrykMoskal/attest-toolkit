# bank-server

Fake-bank API for the bank-host demo.

## Start from repo root

- **Mock / simulators:** `pnpm run demo:server` (sets `ATTEST_MODE=mock`; do not use for Android milestone 5).
- **Real attestation:** copy `examples/bank-server/.env` from `.env.example`, then:

```bash
pnpm run preflight:android-device
pnpm run demo:server:real
```

`demo:server:real` loads `.env` via `node --env-file`; it does not set `ATTEST_ALLOW_MOCK`.