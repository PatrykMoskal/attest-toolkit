---
"@attest-toolkit/native": patch
---

New option `configure({ mockVerdict })` for mock mode: `"trusted"` (default), `"unrecognized-app"`, `"untrusted"` or `"key-unknown"`. It lets you test the step-up, deny and re-attest paths on a simulator. With `mode: "real"`, `configure` rejects `E_NOT_CONFIGURED`. New exported type: `AttestMockVerdict`.
