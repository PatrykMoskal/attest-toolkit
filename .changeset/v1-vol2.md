---
"attest-apple": major
"attest-core": major
"attest-google": major
"attest-middleware-express": major
"attest-store-memory": major
"attest-store-redis": major
---

1.0 volume 2 (server and client completion).

Breaking changes:

- POST /attest: `keyId` must be 1-64 base64/base64url characters, otherwise 400 `invalid_request`.
- Phase 2 leftovers: no onVerdict for an invalid-JSON 400; client aborts are not reported to onError; bodyTimeoutMs must be > 0; JSON bodies must be an object or array; apple.teamId may not contain a dot.
- M3 memory store: expired nonces report "expired"; ttlSec validated; maxNonces cap (100 000) and a 60 s sweep; close().
- M3 Redis store: options object ({ prefix, keyTtlSec }); keys use the {attest} hash tag (Cluster-safe), so existing key records under the old layout (`attest:key:<id>`) are not read: re-register devices, or copy `<prefix>key:*` to `<prefix>{attest}:key:*` before upgrading; requires Redis 4.0.0 or later; scripts via defineCommand; exec() errors surface; expired nonces report "expired".
- M3 rate limiting: RateLimiter is { hit(key, limit, windowSec) }; InMemoryRateLimiter with eviction; RedisRateLimiter; client IP from config.trustProxy (default false: behind a proxy or load balancer you must set config.trustProxy, otherwise all clients share one limit); POST /attest limited per IP and keyId; config.rateLimits.
- A5: registration stores validationCategory and enforces apple.allowedValidationCategories (default [4]); development keys are rejected at assertion time unless allowed.
- A7: Android tokens older than google.maxTokenAgeSec (default 60) or >10 s in the future give TOKEN_EXPIRED.
- A8: createGoogleApiDecodeHooks (optional peer @googleapis/playintegrity >=18 <29, install it yourself; 5 s timeout; the decode request is aborted at the deadline). New AttestDependencyError: verifier hooks throw it for network/quota failures, which give 503 instead of SIGNATURE_INVALID.
