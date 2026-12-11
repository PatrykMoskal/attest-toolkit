/**
 * R8: a verifier hook throws this when a dependency it needs is unavailable
 * (network, timeout, quota, missing peer, bad service credentials). It is not
 * the client's fault, so the middleware answers 503 (onError cause
 * "dependency_failed") instead of treating the proof as invalid.
 */
const BRAND = Symbol.for("attest-toolkit.AttestDependencyError");

export class AttestDependencyError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "AttestDependencyError";
    // Non-enumerable own brand: survives a second copy of @attest-toolkit/core, where instanceof fails.
    Object.defineProperty(this, BRAND, { value: true });
  }

  /** Cross-copy safe check. Prefer it to `instanceof`. Never throws. */
  static is(e: unknown): e is AttestDependencyError {
    return e !== null && typeof e === "object" && (e as Record<symbol, unknown>)[BRAND] === true;
  }
}
