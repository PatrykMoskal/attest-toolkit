---
"@attest-toolkit/native": major
---

- B5/B6/B8 (JS): attestFetch (FIFO, exact bytes, K8 PATH, one KEY_UNKNOWN recovery), resetKey, AttestError codes, configure validation, lazy TurboModule (codegen RNAttestSpec), react-native >= 0.76.
- Review fixes (I1-I3): URL encode sets match the native stacks (`|^[]` in path; `{}|^`'[]` in query; lone `%` becomes `%25`); `attestFetch` omits `body` when empty and defaults Content-Type (`text/plain;charset=UTF-8` for strings, `application/octet-stream` for bytes) when the caller gives none; `getAttestModule` is no longer exported from the package index (SPEC §7 surface).
- B1/B2/B7 (iOS): real App Attest registration and assertions, Keychain storage with reinstall detection, stable error codes, mock only in debug builds.
- B3/B4/B7 (Android): Play Integrity Standard API with provider caching and one re-prepare, robust challenge fetch, stable error codes, mock only in debuggable builds.
- Documented client behaviour (SPEC §7.1): every method except `configure` rejects `E_NOT_CONFIGURED` before `configure()`; Android Play calls time out after 30 s (`E_ATTEST_REJECTED`) and `E_INTEGRITY_<n>` carries the numeric Play error code (for example `E_INTEGRITY_-19`); iOS `E_KEY_INVALID`/`E_KEYCHAIN`/`E_NONCE_TIMEOUT` rules; a non-HTTP challenge response is `E_NONCE_HTTP_0` on both platforms.
