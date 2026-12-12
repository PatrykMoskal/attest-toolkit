---
"@attest-toolkit/core": patch
"@attest-toolkit/google": patch
"@attest-toolkit/middleware-express": patch
---

Android hardening.

- Android tokens with characters outside `A-Za-z0-9_.-` or longer than 16384 characters now give `SIGNATURE_INVALID` without calling Google's decode API.
- New optional `rateLimits.verifyPerIpPerMinute` limits verifier calls on protected routes per client IP (429 `rate_limited`). It has no default. Size it for CGNAT.
- `createGoogleApiDecodeHooks` exposes `packageName`. Setup throws when it differs from `config.google.packageName`. `google.cloudProjectNumber` is informational only.
- `onError` is called once with cause `trust_proxy_unset` when `X-Forwarded-For` is present but `trustProxy` is `false`.
