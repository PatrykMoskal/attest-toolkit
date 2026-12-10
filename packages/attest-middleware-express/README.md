# @attest-toolkit/middleware-express

Express middleware for attest-toolkit: challenge and registration endpoints, and protected routes. Express 4.21+ or 5.

```bash
npm install @attest-toolkit/middleware-express express
npm install @attest-toolkit/apple @attest-toolkit/google   # the platforms you serve
```

`@attest-toolkit/apple` and `@attest-toolkit/google` are optional peers. If a configured platform's package is missing, the middleware answers 503 `attest_unavailable` and `onError` names the package. TypeScript projects with `skipLibCheck: false` need both platform packages installed (at least as devDependencies), because the middleware's types reference them.

## API

| Export | Purpose |
|---|---|
| `createAttestRouter(deps)` | Router with `GET /attest/challenge` and `POST /attest`. |
| `attest(deps, { policy })` | Handlers for a protected route: body capture, then verification. |
| `attestMiddleware(deps, { policy })` | Verification only. You must capture the body yourself. |
| `attestRawBodyVerify` | `verify` option for a global `express.json()`. |
| `rawBodyCapture(options)` | Body capture handler (used by `attest()`). |
| `createAttestErrorHandler({ onError? })`, `wrapAsync` | Error handling helpers. |
| `InMemoryRateLimiter` | Default rate limiter. One process only. |
| `verifyAttestedRequest`, `applyPolicy`, `rejectionFor`, `sendAttestError` | Lower-level helpers. |

```ts
app.use(createAttestRouter(deps));
app.post("/transfer", ...attest(deps, { policy }), handler);
```

The verdict is on `req.attest`. See [integration.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/docs/integration.md) for a full server.

## Options

`deps`:

| Field | Purpose |
|---|---|
| `store` | An `AttestStore`. Required. |
| `config` | Server config. Required ([SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.8). |
| `appleHooks`, `googleHooks` | Platform verifiers. |
| `rateLimit` | A `RateLimiter`. Default `InMemoryRateLimiter`. |
| `onError(err, { stage, cause })` | Called once per internal failure. |
| `onVerdict(event)` | Called once per policy decision. |

`attest` options: `policy` (required), `bodyLimitBytes` (default 102400), `bodyTimeoutMs` (default 10000).

## Errors

Every non-2xx body is `{ error, reasons }`.

| Status | `error` | Cause |
|---|---|---|
| 400 | `invalid_request` | Bad JSON, body or `purpose`. |
| 401 | `attest_key_unknown` | Key not registered. The client re-registers. |
| 403 | `attest_denied` | Policy `deny`, or a bad proof. |
| 408 | `request_timeout` | Body too slow. |
| 409 | `key_exists` | The `keyId` is registered. |
| 413 | `payload_too_large` | Body over the limit. |
| 415 | `unsupported_media_type` | `Content-Encoding` other than `identity`. |
| 428 | `attest_step_up` | Policy `step-up`. |
| 429 | `rate_limited` | Rate limit reached. |
| 501 | `verifier_not_configured` | `POST /attest` without an iOS verifier. |
| 503 | `attest_unavailable` | Store or dependency failure. |

Full table: [SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.4.

MIT. Node 24 or later. Contract: [SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.
