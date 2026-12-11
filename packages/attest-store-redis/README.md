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
| `ADVANCE_COUNTER_SCRIPT`, `CONSUME_NONCE_SCRIPT`, `SAVE_KEY_SCRIPT`, `RATE_HIT_SCRIPT` | The Lua sources. |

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

Keys are `${prefix}nonce:<n>`, `${prefix}key:<id>` and `${prefix}rl:<key>`. Each script touches one key, so Redis Cluster works without a hash tag. See [integration.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/docs/integration.md#multiple-instances-redis). Keys from rc.0 are not migrated: devices re-attest and in-flight nonces expire.

## Errors

| Error | When |
|---|---|
| Redis client error | The call rejects. The middleware answers 503 `attest_unavailable` and calls `onError`. |
| `TypeError` | `putNonce` gets a `ttlSec` that is not a positive integer. |

MIT. Node 24 or later. Contract: [SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.
