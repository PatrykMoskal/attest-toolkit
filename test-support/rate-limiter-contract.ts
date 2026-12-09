// Test-only code, not published. Shared by every RateLimiter implementation.
import { describe, expect, it } from "vitest";

/** Structural copy of the middleware `RateLimiter`, so test-support has no package dependency. */
interface RateLimiterLike {
  hit(key: string, limit: number, windowSec: number): Promise<boolean>;
}

export function runRateLimiterContract(
  name: string,
  make: () => Promise<{ limiter: RateLimiterLike; close(): Promise<void> }>,
): void {
  describe(`${name} rate limiter contract`, () => {
    async function withLimiter(fn: (l: RateLimiterLike) => Promise<void>): Promise<void> {
      const { limiter, close } = await make();
      try {
        await fn(limiter);
      } finally {
        await close();
      }
    }

    it("allows up to the limit in a window, then refuses", () =>
      withLimiter(async (l) => {
        expect(await l.hit("k", 2, 60)).toBe(true);
        expect(await l.hit("k", 2, 60)).toBe(true);
        expect(await l.hit("k", 2, 60)).toBe(false);
        expect(await l.hit("k", 2, 60)).toBe(false);
      }));

    it("starts a new window after windowSec", () =>
      withLimiter(async (l) => {
        expect(await l.hit("k", 1, 1)).toBe(true);
        expect(await l.hit("k", 1, 1)).toBe(false);
        await new Promise((r) => setTimeout(r, 1100));
        expect(await l.hit("k", 1, 1)).toBe(true);
      }));

    it("keeps separate keys independent", () =>
      withLimiter(async (l) => {
        expect(await l.hit("a", 1, 60)).toBe(true);
        expect(await l.hit("a", 1, 60)).toBe(false);
        expect(await l.hit("b", 1, 60)).toBe(true);
      }));
  });
}
