// Public API, frozen by SPEC 7.12 and src/api-surface.test.ts.
import type { require as requirePolicy } from "./policy.js";

/** The builder returned by `require()`. Not constructible: use `require()`. */
export type PolicyBuilder = ReturnType<typeof requirePolicy>;

export { ATTEST_HEADERS } from "./types.js";
export type {
  AttestKeyRecord,
  AttestServerConfig,
  AttestStore,
  ConsumeNonceResult,
  NoncePurpose,
  PolicyAction,
  ReasonCode,
  ResolvedAttestServerConfig,
  Verdict,
} from "./types.js";
export { computeClientHash, concatClientHashPayload, encodeClientHashBase64 } from "./hashing.js";
export { attestServerConfigSchema, iosAttestBodySchema, verdictSchema } from "./schemas.js";
export {
  REASON_CLASS,
  evaluatePolicy,
  require,
  resolvePolicy,
  unverifiedVerdict,
  type AppLevel,
  type DeviceLevel,
  type PolicyConfig,
  type PolicyInput,
  type PolicyRequirements,
} from "./policy.js";
export {
  assertProdGuardrails,
  isDevEnvironment,
  resolveServerConfig,
  type GuardrailEnv,
} from "./config.js";
export { challengeExpiresAt, generateNonce } from "./challenge.js";
export { AttestDependencyError } from "./errors.js";
