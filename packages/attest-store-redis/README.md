# @attest-toolkit/store-redis

Redis `AttestStore` and rate limiter for attest-toolkit. Use them when you run more than one server instance.

```bash
npm install @attest-toolkit/store-redis ioredis
```

## API

| Export | Purpose |
|---|---|
| `RedisAttestStore(redis, options?)` | Nonce and key store. Nonce consume, key save and counter advance are Lua scripts. `putNonce` is a `MULTI`/`EXEC` of `HSET` and `EXPIRE`. `getKey` uses `HGETALL` and `deleteKey` uses `DEL`. |
| `RedisRateLimiter(redis, options?)` | Fixed-window rate limiter. Pass it as `rateLimit`. |

```ts
import { RedisAttestStore, RedisRateLimiter } from "@attest-toolkit/store-redis";
import { Redis } from "ioredis";

const redis = new Redis(process.env.REDIS_URL ?? "");
const store = new RedisAttestStore(redis);
const rateLimit = new RedisRateLimiter(redis);
```

## Options

| Option | Applies to | Default |
|---|---|---|
| `prefix` | both | `"attest:"`. Must end with `:`. |
| `keyTtlSec` | store | none (key records do not expire) |

Keys are `${prefix}nonce:<n>`, `${prefix}key:<id>` and `${prefix}rl:<key>`. Each script touches one key, so Redis Cluster works without a hash tag. See [integration.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/docs/integration.md#multiple-instances-redis). Keys from rc.0 are not migrated: devices re-attest and in-flight nonces expire. Expect a burst of re-attestation, which counts against `registerPerIpPerMinute`.

Upgrading from rc.0 needs a stop-the-world cutover, because the two layouts cannot read each other's nonces (a mixed fleet gives 403 `NONCE_UNKNOWN`). In this order:

1. Stop or drain every rc.0 instance.
2. Delete the rc.0 hash-tagged keys (`<prefix>` followed by the tag; `SCAN` for them and `UNLINK` them, as they have no TTL by default) and any untagged `<prefix>key:*` records left from before rc.0 (the rc.0 migration copied them and may have kept the originals).
3. Start rc.1. Requests in flight during the cutover get 403 `NONCE_UNKNOWN`; clients must resend them.

## Errors

| Error | When |
|---|---|
| Redis client error | The call rejects. The middleware answers 503 `attest_unavailable` and calls `onError`. |
| `TypeError` | `putNonce` gets a `ttlSec` that is not a positive integer. |

MIT. Node 24 or later. Contract: [SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.
