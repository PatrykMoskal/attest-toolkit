---
"@attest-toolkit/apple": minor
"@attest-toolkit/core": minor
"@attest-toolkit/google": minor
"@attest-toolkit/middleware-express": minor
---

v1.0 critical fixes. Breaking changes:

- `AppleVerifyHooks.verifyAssertion` no longer receives `signCount`. Custom hooks must call node-app-attest with `signCount` 0 and let the toolkit own counter checks.
- Hard reason codes (see SPEC section 7.7) always deny, regardless of `onFail` or `onUnverified`. `requirements.trusted` is deprecated and has no effect.
- Protected routes reject bodies over `bodyLimitBytes` (default 102400) with `413`.
- Unknown or unconfigured platforms are now treated as unverified (`onUnverified`), not `onFail`.
- Android requires the package name to match in both `appIntegrity` and `requestDetails`.
