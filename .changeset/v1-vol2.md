---
"@attest-toolkit/apple": major
"@attest-toolkit/core": major
"@attest-toolkit/google": major
"@attest-toolkit/middleware-express": major
"@attest-toolkit/store-memory": major
"@attest-toolkit/store-redis": major
---

1.0 volume 2 (server and client completion).

Breaking changes:

- POST /attest: `keyId` must be 1-64 base64/base64url characters, otherwise 400 `invalid_request`.
- Phase 2 leftovers: no onVerdict for an invalid-JSON 400; client aborts are not reported to onError; bodyTimeoutMs must be > 0; JSON bodies must be an object or array; apple.teamId may not contain a dot.
- M3 memory store: expired nonces report "expired"; ttlSec validated; maxNonces cap (100 000) and a 60 s sweep; close().
- M3 Redis store: options object ({ prefix, keyTtlSec }); keys use the {attest} hash tag (Cluster-safe), so existing key records under the old layout (`attest:key:<id>`) are not read: re-register devices, or stop/drain old-version workers, copy `<prefix>key:*` to `<prefix>{attest}:key:*` with TTLs (DUMP/PTTL/RESTORE ... REPLACE, TTL 0 for no expiry), then start the new version (nonces are not copied; see SPEC for the rollback procedure: never run the old version on the old records after the new one has accepted an assertion or a registration, and delete old-layout keys only after committing to the new version); requires Redis 4.0.0 or later; scripts via defineCommand; exec() errors surface; expired nonces report "expired".
- M3 rate limiting: RateLimiter is { hit(key, limit, windowSec) }; InMemoryRateLimiter with eviction; RedisRateLimiter; client IP from config.trustProxy (default false: behind a proxy or load balancer you must set config.trustProxy, otherwise all clients share one limit); POST /attest limited per IP and keyId (the keyId budget is charged before proof of ownership; accepted, see SPEC); config.rateLimits; IPv6 keyed per /64 (IPv4-mapped and NAT64 `64:ff9b::/96` addresses keyed as the embedded IPv4).
- Config: apple.allowedValidationCategories must be a non-empty list of uint32; production refuses category 3; Google timeoutMs must be a positive integer.
- A5: registration stores validationCategory and enforces apple.allowedValidationCategories (default [4]); development keys are rejected at assertion time unless allowed.
- A7: Android tokens older than google.maxTokenAgeSec (default 60) or >10 s in the future give TOKEN_EXPIRED.
- A8: createGoogleApiDecodeHooks (optional peer @googleapis/playintegrity >=18 <29, install it yourself; 5 s timeout; the decode request is aborted at the deadline). New AttestDependencyError: verifier hooks throw it for network/quota failures, which give 503 instead of SIGNATURE_INVALID.
- R8: AttestDependencyError.is() recognises the error across duplicate @attest-toolkit/core copies; a decodeToken hook resolving to a non-object gives SIGNATURE_INVALID.
- @attest-toolkit/google: createGoogleApiDecodeHooks accepts service-account JSON only (client_email and private_key; checked at creation); external_account and authorized_user credentials throw TypeError. `credentials` is service-account keys; for ADC or Workload Identity Federation pass a ready `client` (exactly one of `credentials` / `client` is required, else TypeError). universe_domain and quota_project_id from the key are honoured.
- Exports MemoryAttestStoreOptions and RedisAttestStoreOptions; the test-only importer option is no longer public.
