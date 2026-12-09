---
"attest-core": major
"attest-middleware-express": major
---

1.0 volume 2 (server and client completion).

Breaking changes:

- Ruling: O5 kept R6 (owner accepted defaults)
- Phase 2 leftovers: no onVerdict for an invalid-JSON 400; client aborts are not reported to onError; bodyTimeoutMs must be > 0; JSON bodies must be an object or array; apple.teamId may not contain a dot.
