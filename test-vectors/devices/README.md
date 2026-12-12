# Recorded device fixtures (B6 / E5)

Committed JSON here comes from **physical device** sessions after personal-data review in `docs/device-runs/*`.

- **Android (D1):** decoded Play Integrity payload only — no encrypted token.
- **Android (D5):** fixtures pin verdict mapping and **token freshness**, not request-hash binding.

## `android-token.json`

Produced after a Play **Send transfer 200** row. Schema:

| Field | Meaning |
|-------|---------|
| `recordedAt` | ISO timestamp from the recorder |
| `packageName` / `cloudProjectNumber` | Server config at record time |
| `verify` | `method`, `path`, `nonce`, `bodyB64` for `verifyAndroidToken` |
| `payload` | `PlayIntegrityPayload` from `ATTEST_RECORD_DIR` |
| `expected` | `ok`, `trusted`, `app`, `device`, `reasons` |

Tests: `packages/attest-google/src/fixtures.test.ts`.