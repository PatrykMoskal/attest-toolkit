# Integration guide

How to add attest-toolkit to an Express server. For the full contract, see [SPEC.md](../SPEC.md) §7. For the threat model, see [threat-model.md](./threat-model.md).

## Middleware order

1. Mount `createAttestRouter(deps)` first. It serves `GET /attest/challenge` and `POST /attest`. It parses its own JSON (64 kb limit).
2. Mount `attest(deps, { policy })` on each protected route. It reads the raw body itself, so no body parser may run before it on that route.
3. Mount other body parsers after the protected routes, or use `attestRawBodyVerify` (below).

The `deps` object is the same for the router and for `attest()`.

<!-- snippet: docs/snippets/server-quickstart.ts -->
```ts
import { createNodeAppAttestHooks } from "@attest-toolkit/apple";
import { require } from "@attest-toolkit/core";
import { attest, createAttestRouter } from "@attest-toolkit/middleware-express";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";

// Android also needs config.google and googleHooks: see Production checklist in docs/integration.md.
const deps = {
  store: new MemoryAttestStore(),
  config: { mode: "real" as const, apple: { appIds: ["TEAMID.com.example.app"] } },
  appleHooks: createNodeAppAttestHooks(),
};
const policy = require({ app: "genuine", device: ["strong", "standard"] }).onFail("step-up");

const app = express();
app.use(createAttestRouter(deps));
app.post("/transfer", ...attest(deps, { policy }), (req, res) => {
  res.json({ ok: true, amount: (req.body as { amount?: number }).amount });
});
app.listen(3000);
```

### Global body parsers

A global parser (for example `express.json()`) reads the body before `attest()`. The hash then cannot match, and a request with a proof gets 403 `HASH_MISMATCH`. Pass `attestRawBodyVerify` to keep the raw bytes.

<!-- snippet: docs/snippets/body-parsers.ts -->
```ts
import { attestRawBodyVerify } from "@attest-toolkit/middleware-express";
import express from "express";

const app = express();
// A global parser must keep the raw bytes, or attest() denies with HASH_MISMATCH.
app.use(express.json({ verify: attestRawBodyVerify }));
```

`attest()` rejects a body larger than `bodyLimitBytes` (default 102400) with 413 `payload_too_large`. It rejects a body that arrives later than `bodyTimeoutMs` (default 10000) with 408 `request_timeout`. Both options are on `attest(deps, { policy, bodyLimitBytes, bodyTimeoutMs })`.

With a global parser plus `attestRawBodyVerify`, these route options do not apply: `attest()` sees the kept bytes and skips its own read. Set the size limit with the parser's `limit` option. The parser has no deadline: set one on the HTTP server (`server.requestTimeout`) or in your reverse proxy.

## Compression

The client hashes the exact bytes on the wire, before content decoding. Do not compress request bodies. Do not use a proxy that decompresses them.

A request with a `Content-Encoding` other than `identity` gets 415 `unsupported_media_type`. This check runs first, because a global parser may already have decoded the body. Response compression is not affected.

## Proxies and client IP

A proxy must not rewrite the request path or query string. The client signs `PATH` as sent, so a rewrite (for example stripping a `/api` prefix) changes the signed request, so it gets 403: `HASH_MISMATCH` on Android, `SIGNATURE_INVALID` on iOS. Use a proxy that forwards the path unchanged, or mount the routes at the public path.

Rate limits use the client IP. Behind a reverse proxy, every request shows the proxy IP unless you set `config.trustProxy`. If a request carries `X-Forwarded-For` while `trustProxy` is `false`, `onError` is called once with cause `trust_proxy_unset`. Size `rateLimits.verifyPerIpPerMinute` (optional, no default) for carrier-grade NAT: many mobile users can share one IP, so a low value rejects real users. Build deps once and reuse them, or pass `rateLimit`, so routes share the verify budget.

<!-- snippet: docs/snippets/trust-proxy.ts -->
```ts
import { createNodeAppAttestHooks } from "@attest-toolkit/apple";
import { createAttestRouter } from "@attest-toolkit/middleware-express";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";

const app = express();
// Behind one reverse proxy. The rate limiter reads the client IP from X-Forwarded-For.
app.use(
  createAttestRouter({
    store: new MemoryAttestStore(),
    config: { mode: "real", trustProxy: 1, apple: { appIds: ["TEAMID.com.example.app"] } },
    appleHooks: createNodeAppAttestHooks(),
  }),
);
```

| `trustProxy` | Meaning |
|---|---|
| `false` (default) | Use the socket address. Ignore `X-Forwarded-For`. |
| integer `n` | Trust the last `n` proxy hops. |
| `true` | Trust every hop. A client can fake its IP. Do not use it on the open internet. |
| string | An address, subnet or list, as in Express `trust proxy`. |

Also set `app.set("trust proxy", …)` to the same value if your own code reads `req.ip`.

## Multiple instances (Redis)

The default store and rate limiter live in one process. With more than one instance, a nonce issued by one instance fails on another. Use the Redis store and the Redis rate limiter.

<!-- snippet: docs/snippets/redis-multi-instance.ts -->
```ts
import { createNodeAppAttestHooks } from "@attest-toolkit/apple";
import { createAttestRouter } from "@attest-toolkit/middleware-express";
import { RedisAttestStore, RedisRateLimiter } from "@attest-toolkit/store-redis";
import express from "express";
import { Redis } from "ioredis";

const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379");
const app = express();
app.use(
  createAttestRouter({
    store: new RedisAttestStore(redis),
    rateLimit: new RedisRateLimiter(redis),
    config: {
      mode: "real",
      // Set only when every request arrives through exactly one proxy that overwrites X-Forwarded-For.
      trustProxy: 1,
      apple: { appIds: ["TEAMID.com.example.app"] },
    },
    appleHooks: createNodeAppAttestHooks(),
  }),
);
```

- Keys are `${prefix}nonce:<n>` and `${prefix}key:<id>`. Each Lua script touches one key, so it is atomic on Redis Cluster without a hash tag. Keys from rc.0 are not migrated: devices re-attest and in-flight nonces expire. Upgrading from rc.0 needs a stop-the-world cutover: stop or drain every rc.0 instance before starting rc.1, because the two layouts cannot read each other's nonces (a mixed fleet gives 403 `NONCE_UNKNOWN`). Before starting rc.1, delete any untagged `<prefix>key:*` records left from before rc.0 (the rc.0 migration copied them and may have kept the originals), as well as the rc.0 hash-tagged keys.
- `RedisAttestStore(redis, { prefix?, keyTtlSec? })`. `prefix` must end with `:`.
- `RedisRateLimiter(redis, { prefix? })`. Its keys are `${prefix}rl:<key>`, for example `${prefix}rl:verify:ip:<ip>`.
- If Redis fails, the server answers 503 `attest_unavailable`. It never allows the request.

## Custom Google decoder

`createGoogleApiDecodeHooks` decodes the Play Integrity token with Google's API. You can replace it with `createPlayIntegrityDecodeHooks(decode)`.

**Warning.** The server treats an error from your decoder in one of two ways:

- A plain `Error` means the token is bad. The request is denied (`SIGNATURE_INVALID`).
- An `AttestDependencyError` means your decoder or its credentials failed. The server answers 503 and the client can retry.

If you throw a plain `Error` for an outage, every user is denied while the outage lasts. Use `AttestDependencyError.is(e)`, not `instanceof`, when you check an error.

<!-- snippet: docs/snippets/custom-decoder.ts -->
```ts
import { AttestDependencyError } from "@attest-toolkit/core";
import { createPlayIntegrityDecodeHooks, type PlayIntegrityPayload } from "@attest-toolkit/google";

declare function callMyDecoder(token: string): Promise<PlayIntegrityPayload>;
declare function isDecoderOutage(e: unknown): boolean;

// A plain Error from the hook means the token is bad: the request is denied.
// An AttestDependencyError means your decoder is down: the server answers 503.
export const googleHooks = createPlayIntegrityDecodeHooks(async (token) => {
  try {
    return await callMyDecoder(token);
  } catch (cause) {
    // Wrap only outages. A token rejection stays a plain Error, which means deny.
    if (isDecoderOutage(cause)) {
      throw new AttestDependencyError("decoder unavailable", { cause });
    }
    throw cause;
  }
});
```

## Production checklist

<!-- snippet: docs/snippets/production-config.ts -->
```ts
import { createNodeAppAttestHooks } from "@attest-toolkit/apple";
import { createGoogleApiDecodeHooks } from "@attest-toolkit/google";
import { createAttestRouter } from "@attest-toolkit/middleware-express";
import { RedisAttestStore, RedisRateLimiter } from "@attest-toolkit/store-redis";
import { Redis } from "ioredis";

const redis = new Redis(process.env.REDIS_URL ?? "");
const packageName = "com.example.app";

function googleCredentials(): object {
  try {
    return JSON.parse(process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON ?? "") as object;
  } catch {
    // Never echo the parse error: it can contain the secret.
    throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON is not valid JSON");
  }
}

export const router = createAttestRouter({
  store: new RedisAttestStore(redis),
  rateLimit: new RedisRateLimiter(redis),
  config: {
    mode: "real",
    // Set only when every request arrives through exactly one proxy that overwrites X-Forwarded-For.
    trustProxy: 1,
    apple: { appIds: ["TEAMID.com.example.app"], allowedValidationCategories: [4] },
    google: { packageName, cloudProjectNumber: "123456789012" },
    rateLimits: { challengePerIpPerMinute: 120, registerPerIpPerMinute: 30 },
  },
  appleHooks: createNodeAppAttestHooks(),
  googleHooks: createGoogleApiDecodeHooks({
    credentials: googleCredentials(),
    packageName,
  }),
  // Log the stage and cause only: err can carry tokens.
  onError: (_err, ctx) => console.error("attest", ctx.stage, ctx.cause),
  onVerdict: (e) => console.info("attest", e.route, e.platform, e.action, e.reasons),
});
```

- [ ] `mode: "real"`. Mock mode needs `ATTEST_ALLOW_MOCK=1` and a `NODE_ENV` of `development`, `test` or `sit`. An unset `NODE_ENV` counts as production. The server refuses to start otherwise.
- [ ] `debug` is off. With `debug: true`, responses carry the `verdict`. Production refuses it.
- [ ] `apple.allowDevelopmentEnvironment` is `false`.
- [ ] `apple.allowedValidationCategories` is `[4]` (App Store only). Add `2` for TestFlight. Never add `3` in production.
- [ ] Redis store and Redis rate limiter, as above.
- [ ] `trustProxy` matches your proxy chain.
- [ ] `rateLimits` fit your traffic (defaults: 120 challenges per IP per minute, 30 registrations per IP per minute, 10 per `keyId` per hour).
- [ ] `onError` and `onVerdict` send to your logs and metrics. A throw from either never changes the response. Do not log tokens or credentials.
- [ ] Secrets (Google credentials JSON, `REDIS_URL`) come from the environment, never from source.
- [ ] Serve over HTTPS only.
