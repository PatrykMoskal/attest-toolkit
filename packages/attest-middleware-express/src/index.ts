// Public API, frozen by SPEC 7.12 and src/api-surface.test.ts.
export {
  createAttestRouter,
  attest,
  attestMiddleware,
  type AttestOptions,
  type CreateAttestRouterOptions,
} from "./middleware.js";
export type {
  AttestErrorCause,
  AttestErrorContext,
  AttestStage,
  OnAttestError,
} from "./async-errors.js";
export { attestRawBodyVerify, rawBodyCapture } from "./body.js";
export type {
  AttestMiddlewareDeps,
  AttestRequest,
  AttestVerdictEvent,
  RateLimiter,
} from "./types.js";
export { InMemoryRateLimiter, type InMemoryRateLimiterOptions } from "./rate-limit.js";
