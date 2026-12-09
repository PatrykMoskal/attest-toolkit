---
"attest-native": major
---

- B5/B6/B8 (JS): attestFetch (FIFO, exact bytes, K8 PATH, one KEY_UNKNOWN recovery), resetKey, AttestError codes, configure validation, lazy TurboModule (codegen RNAttestSpec), react-native >= 0.76.
- Review fixes (I1-I3): URL encode sets match the native stacks (`|^[]` in path; `{}|^`'[]` in query; lone `%` becomes `%25`); `attestFetch` omits `body` when empty and defaults Content-Type (`text/plain;charset=UTF-8` for strings, `application/octet-stream` for bytes) when the caller gives none; `getAttestModule` is no longer exported from the package index (SPEC §7 surface).
- B1/B2/B7 (iOS): real App Attest registration and assertions, Keychain storage with reinstall detection, stable error codes, mock only in debug builds.
- B3/B4/B7 (Android): Play Integrity Standard API with provider caching and one re-prepare, robust challenge fetch, stable error codes, mock only in debuggable builds.
