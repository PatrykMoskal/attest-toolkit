import type { Request } from "express";
import { isIP } from "node:net";
import proxyaddr from "proxy-addr";
import { safeInvoke, type AttestStage, type OnAttestError } from "./async-errors.js";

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

/**
 * M16: reports once (per call to this factory) that a request carried
 * X-Forwarded-For while `trustProxy` is false: behind a proxy every client then
 * shares the proxy's rate-limit bucket.
 */
export function createProxyWarner(
  trustProxy: boolean | number | string,
  onError: OnAttestError | undefined,
): (req: Request, stage: AttestStage) => void {
  let reported = false;
  return (req, stage) => {
    if (
      reported ||
      (trustProxy !== false && trustProxy !== 0) ||
      req.headers["x-forwarded-for"] === undefined
    )
      return;
    reported = true;
    safeInvoke(
      onError,
      new Error(
        "trust_proxy_unset: X-Forwarded-For is present but config.trustProxy is false; all clients behind the proxy share one rate-limit bucket",
      ),
      { stage, cause: "trust_proxy_unset" },
    );
  };
}

/** The client IP. With `trustProxy: false` it is the socket address. */
export function clientIp(req: Request, trust: TrustFn): string {
  return proxyaddr(req, trust) || "unknown";
}

/** Expand an IPv6 address (no zone) to its eight 16-bit groups. Input must satisfy `isIP(...) === 6`. */
function ipv6Groups(ip: string): number[] {
  let text = ip;
  const lastColon = text.lastIndexOf(":");
  if (text.includes(".")) {
    // Trailing dotted IPv4 (::ffff:1.2.3.4) is two groups.
    const o = text
      .slice(lastColon + 1)
      .split(".")
      .map(Number);
    const hi = (((o[0] ?? 0) << 8) | (o[1] ?? 0)).toString(16);
    const lo = (((o[2] ?? 0) << 8) | (o[3] ?? 0)).toString(16);
    text = `${text.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const [head = "", tail] = text.split("::");
  const h = head === "" ? [] : head.split(":");
  const t = tail === undefined || tail === "" ? [] : tail.split(":");
  const fill = tail === undefined ? [] : new Array<string>(8 - h.length - t.length).fill("0");
  return [...h, ...fill, ...t].map((g) => parseInt(g, 16));
}

/**
 * Rate-limit key part for a client address. One IPv6 host owns a whole /64, so
 * IPv6 is keyed by its /64 (`xxxx:xxxx:xxxx:xxxx::/64`, lowercase, zero-padded);
 * an IPv4-mapped address (`::ffff:a.b.c.d`, or the hex form) and a NAT64 address
 * (`64:ff9b::/96`) key as the embedded IPv4. IPv4
 * and anything that is not an IP (such as "unknown") come back unchanged.
 * Never throws.
 */
export function rateLimitIpKey(ip: string): string {
  const addr = ip.includes("%") ? ip.slice(0, ip.indexOf("%")) : ip;
  if (isIP(addr) !== 6) return ip;
  const g = ipv6Groups(addr);
  if (g.length !== 8) return ip;
  const mapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
  // NAT64 well-known prefix 64:ff9b::/96: the last 32 bits are the client's IPv4 address.
  const nat64 = g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0);
  if (mapped || nat64) {
    const [a = 0, b = 0] = g.slice(6);
    return `${a >> 8}.${a & 0xff}.${b >> 8}.${b & 0xff}`;
  }
  return `${g
    .slice(0, 4)
    .map((x) => x.toString(16).padStart(4, "0"))
    .join(":")}::/64`;
}
