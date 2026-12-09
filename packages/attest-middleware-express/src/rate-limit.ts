import type { Request } from "express";
import proxyaddr from "proxy-addr";

export interface InMemoryRateLimiterOptions {
  /** Max tracked keys. Default 10_000. At the cap, expired windows go first, then the oldest key. */
  maxKeys?: number;
}

/** Fixed-window limiter for one process. Use `RedisRateLimiter` when you run more than one. */
export class InMemoryRateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();
  private readonly maxKeys: number;

  constructor(opts: InMemoryRateLimiterOptions = {}) {
    const maxKeys = opts.maxKeys ?? 10_000;
    if (!Number.isInteger(maxKeys) || maxKeys < 1) {
      throw new TypeError("maxKeys must be a positive integer");
    }
    this.maxKeys = maxKeys;
  }

  async hit(key: string, limit: number, windowSec: number): Promise<boolean> {
    const now = Date.now();
    const entry = this.windows.get(key);
    if (!entry || now >= entry.resetAt) {
      this.windows.delete(key); // re-insert so Map order follows window start
      this.makeRoom(now);
      this.windows.set(key, { count: 1, resetAt: now + windowSec * 1000 });
      return limit >= 1;
    }
    if (entry.count >= limit) return false;
    entry.count += 1;
    return true;
  }

  private makeRoom(now: number): void {
    if (this.windows.size < this.maxKeys) return;
    for (const [k, w] of this.windows) {
      if (now >= w.resetAt) this.windows.delete(k);
    }
    // Insertion order is window-start order, so the first key is the oldest.
    while (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next();
      if (oldest.done) break;
      this.windows.delete(oldest.value);
    }
  }
}

export type TrustFn = (addr: string, i: number) => boolean;

/**
 * R7: compile `config.trustProxy` for `proxy-addr`, the package behind Express
 * `req.ip`. Same meaning as Express `trust proxy`; the app's own setting is
 * never read or changed. Compile once, at construction.
 */
export function compileTrust(trustProxy: boolean | number | string): TrustFn {
  if (typeof trustProxy === "boolean") return () => trustProxy;
  if (typeof trustProxy === "number") return (_addr, i) => i < trustProxy;
  return proxyaddr.compile(trustProxy.split(/ *, */));
}

/** The client IP. With `trustProxy: false` it is the socket address. */
export function clientIp(req: Request, trust: TrustFn): string {
  return proxyaddr(req, trust) || "unknown";
}
