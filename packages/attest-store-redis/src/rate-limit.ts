import type { Redis } from "ioredis";
import { RATE_HIT_SCRIPT } from "./lua.js";

export interface RedisRateLimiterOptions {
  /** Key prefix, must end with ":". Default "attest:". */
  prefix?: string;
}

interface ScriptCommands {
  attestRateHit(key: string, limit: string, windowSec: string): Promise<unknown>;
}

/**
 * Fixed-window rate limiter on Redis. One Lua script runs INCR, then EXPIRE only
 * when the key has no TTL, so the window starts at the first hit and later hits
 * never extend it. It uses no EXPIRE option, so it does not need Redis 7.
 *
 * Cluster: keys are `${prefix}rl:<key>`. The script touches one key, so it is
 * Cluster-safe without a hash tag.
 */
export class RedisRateLimiter {
  private readonly prefix: string;
  private readonly scripts: ScriptCommands;

  constructor(redis: Redis, opts: RedisRateLimiterOptions = {}) {
    const prefix = opts.prefix ?? "attest:";
    if (!prefix.endsWith(":")) {
      throw new TypeError('prefix must end with ":"');
    }
    this.prefix = prefix;
    redis.defineCommand("attestRateHit", { numberOfKeys: 1, lua: RATE_HIT_SCRIPT });
    this.scripts = redis as unknown as ScriptCommands;
  }

  /** `true` means allowed. A Redis error rejects (the middleware answers 503, K2). */
  async hit(key: string, limit: number, windowSec: number): Promise<boolean> {
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new TypeError("limit must be a positive integer");
    }
    if (!Number.isInteger(windowSec) || windowSec <= 0) {
      throw new TypeError("windowSec must be a positive integer");
    }
    const result = await this.scripts.attestRateHit(
      `${this.prefix}rl:${key}`,
      String(limit),
      String(windowSec),
    );
    return Number(result) === 1;
  }
}
