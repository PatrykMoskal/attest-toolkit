# Request hashing (normative)

```
clientHash = SHA-256( UTF8(METHOD) || 0x0A || UTF8(PATH) || 0x0A || UTF8(NONCE) || 0x0A || RAW_BODY_BYTES )
```

- `METHOD` is uppercase.
- `PATH` includes the query string exactly as sent.
- `NONCE` is the server-issued single-use value.
- `RAW_BODY_BYTES` are the exact bytes on the wire. Do not canonicalize JSON.
- iOS signs `clientHash` with `generateAssertion`.
- Android puts `base64(clientHash)` in Play Integrity `requestHash` (max 500 bytes — always hash, never raw body).

Keep in sync with SPEC.md section 7.2 and `test-vectors/hashing.json`.