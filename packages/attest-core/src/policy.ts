import { policyConfigSchema } from "./schemas.js";
import type { PolicyAction, ReasonCode, Verdict } from "./types.js";

// Proof failures: never softened by onFail/onUnverified (SPEC §7.7).
const HARD_REASONS: ReadonlySet<ReasonCode> = new Set<ReasonCode>([
  "NONCE_UNKNOWN",
  "NONCE_REUSED",
  "NONCE_EXPIRED",
  "HASH_MISMATCH",
  "SIGNATURE_INVALID",
  "COUNTER_REGRESSED",
  "KEY_UNKNOWN",
  "TOKEN_EXPIRED",
  "ENVIRONMENT_MISMATCH",
]);

export type DeviceLevel =
  | "strong"
  | "standard"
  | "basic"
  | "none"
  | "unverified";

export type AppLevel = "genuine" | "unrecognized" | "unknown";

export interface PolicyRequirements {
  app?: AppLevel;
  device?: DeviceLevel[];
  /**
   * @deprecated Has no effect. Trust is derived from the verdict; hard reason
   * codes always deny and an untrusted verdict follows `onFail`.
   */
  trusted?: boolean;
}

export interface PolicyConfig {
  requirements: PolicyRequirements;
  onUnverified: PolicyAction;
  onFail: PolicyAction;
}

export class PolicyBuilder {
  private requirements: PolicyRequirements = {};
  private unverifiedAction: PolicyAction = "deny";
  private failAction: PolicyAction = "deny";

  require(req: PolicyRequirements): this {
    this.requirements = { ...this.requirements, ...req };
    return this;
  }

  onUnverified(action: PolicyAction): this {
    this.unverifiedAction = action;
    return this;
  }

  onFail(action: PolicyAction): this {
    this.failAction = action;
    return this;
  }

  build(): PolicyConfig {
    return {
      requirements: this.requirements,
      onUnverified: this.unverifiedAction,
      onFail: this.failAction,
    };
  }
}

export type PolicyInput = PolicyBuilder | PolicyConfig;

/**
 * Normalise a policy given to attest(): call `.build()` on a builder, then
 * validate. Throws TypeError at construction so a bad policy never reaches a
 * request.
 */
export function resolvePolicy(input: PolicyInput): PolicyConfig {
  // Duck type, not instanceof: two installed copies of attest-core must work.
  const candidate =
    input !== null &&
    typeof input === "object" &&
    typeof (input as { build?: unknown }).build === "function"
      ? (input as PolicyBuilder).build()
      : input;
  const parsed = policyConfigSchema.safeParse(candidate);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new TypeError(`attest: invalid policy: ${issues}`);
  }
  return parsed.data;
}

export function require(req: PolicyRequirements): PolicyBuilder {
  const builder = new PolicyBuilder();
  return builder.require(req);
}

export function evaluatePolicy(
  verdict: Verdict,
  config: PolicyConfig,
): PolicyAction {
  if (verdict.reasons.some((reason) => HARD_REASONS.has(reason))) {
    return "deny";
  }

  if (verdict.device === "unverified") {
    return config.onUnverified;
  }

  if (!verdict.trusted) {
    return config.onFail;
  }

  const { requirements } = config;

  if (requirements.app && verdict.app !== requirements.app) {
    return config.onFail;
  }

  if (requirements.device?.length) {
    if (!requirements.device.includes(verdict.device)) {
      return config.onFail;
    }
  }

  return "allow";
}

export function unverifiedVerdict(platform: "ios" | "android" = "ios"): Verdict {
  return {
    trusted: false,
    platform,
    app: "unknown",
    device: "unverified",
    risk: "high",
    reasons: ["UNSUPPORTED_DEVICE"],
    raw: null,
  };
}