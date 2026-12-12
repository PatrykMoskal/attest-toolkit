---
"@attest-toolkit/native": patch
---

`attestFetch` no longer hangs on a request that never answers. Each network attempt now times out after 30 seconds by default and rejects with `E_TIMEOUT`, so the next queued request can run. Set `configure({ requestTimeoutMs })` to change the limit, or `0` to turn it off. Requests that take longer than 30 s, such as large uploads, now fail unless you raise `requestTimeoutMs` or set it to `0`. A request with an already-aborted `signal` now rejects before it is signed. On Android, the module now cancels its background work when React Native reloads.
