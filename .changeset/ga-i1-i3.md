---
"@attest-toolkit/apple": patch
"@attest-toolkit/core": patch
"@attest-toolkit/middleware-express": patch
---

Two behaviour changes to the verdict contract.

- iOS: a key whose app ID matched your configuration now returns `app: "genuine"` in every environment. Before, development and TestFlight keys returned `app: "unknown"`, so `require({ app: "genuine" })` rejected them even with `allowDevelopmentEnvironment: true`.
- Policy: `evaluatePolicy` now returns `"deny"` for every `trusted: false` verdict that is not `device: "unverified"`, whatever `onFail` says. Before, `onFail("allow")` or `onFail("step-up")` could admit an untrusted verdict. `onFail` now applies only to a trusted verdict that misses a `requirements.app` or `requirements.device` rule. `onUnverified` still decides unverified devices.
