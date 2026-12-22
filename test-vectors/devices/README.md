# Recorded device fixtures (B6 / E5)

Committed JSON here comes from **physical device** sessions after personal-data review in `docs/device-runs/*`.

- **Android (D1):** decoded Play Integrity payload only — no encrypted token.
- **Android (D5):** fixtures pin verdict mapping and **token freshness**, not request-hash binding. Tests align `requestDetails.requestHash` from the fixture `verify` block at runtime; they do not replay the wire nonce or assert hash binding to the original request.

## `android-token.json`

Produced after a **Send transfer 200** row (Play-installed build, or no-cost sideload with server `DEMO_ALLOW_SIDELOAD=1`). Promotion steps:

1. Copy `payload` verbatim from the recorder file under `ATTEST_RECORD_DIR`.
2. Set `verify.bodyB64` to base64 of the UTF-8 transfer JSON the app sent on that 200.
3. Set `verify.nonce` to a **fixture label** (e.g. `device-fixture-1`), not the wire nonce.
4. Compute `payloadDigest` = `sha256(JSON.stringify(payload))` (hex) and store it on the fixture.
5. Fill `expected` from the Send transfer 200 verdict (`ok`, `trusted`, `app`, `device`, `reasons`). On the **no-cost sideload path**, expect `app: "unrecognized"`, `reasons: ["APP_UNRECOGNIZED"]`, with `ok: true` and `trusted: true` (soft app reason only). Play path fixtures typically use `app: "genuine"` with empty soft reasons.

Schema:

| Field | Meaning |
|-------|---------|
| `recordedAt` | ISO timestamp from the recorder |
| `packageName` / `cloudProjectNumber` | Server config at record time |
| `payloadDigest` | SHA-256 hex of `JSON.stringify(payload)` at promotion (detects accidental payload edits) |
| `verify` | `method`, `path`, `nonce` (label), `bodyB64` for `verifyAndroidToken` |
| `payload` | `PlayIntegrityPayload` from `ATTEST_RECORD_DIR` (verbatim) |
| `expected` | `ok`, `trusted`, `app`, `device`, `reasons` |

Tests: `packages/attest-google/src/fixtures.test.ts`.

## `ios-attestation.json` and `ios-assertions.json`

Recorded on a physical iPhone, App Attest development environment. Steps: [`docs/device-runs/ios-device-run.md`](../../docs/device-runs/ios-device-run.md).

- `ios-attestation.json`: one `ios-attestation-*.json` recorder file, unchanged.
- `ios-assertions.json`: an array of two `ios-assertion-*.json` recorder files for the same key, in counter order.
- Unlike the Android fixture, these hold the raw proofs, so the tests **do** prove the request-hash binding (a changed body fails).
- They contain the Apple Team ID, bundle ID, key ID and public key. The owner accepts publishing these in the personal-data review.

Tests: `packages/attest-apple/src/fixtures.test.ts`.
