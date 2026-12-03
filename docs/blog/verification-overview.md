# How verification works in attest-toolkit

1. The app calls `GET /attest/challenge` and receives a single-use nonce.
2. `signRequest` hashes `METHOD | PATH | NONCE | raw body` (see [hashing-spec.md](../hashing-spec.md)).
3. iOS signs the hash with App Attest; Android requests a Play Integrity token bound to `base64(hash)`.
4. Middleware consumes the nonce, verifies platform crypto, and produces a unified `Verdict`.
5. Policy maps the verdict to `allow`, `step-up`, or `deny` for the route handler.

For development, `mock` mode uses `X-Attest-Mock-Verdict` while still exercising nonce replay protection.