import { policyConfigSchema } from "./schemas.js";
import type { PolicyAction, ReasonCode, Verdict } from "./types.js";

/**
 * K5: hard = the proof failed (always deny); soft = the proof is valid but
 * describes a weaker app or device (the policy decides); unverified = no
 * proof was possible (onUnverified decides).
 */
export const REASON_CLASS: Readonly<Record<ReasonCode, "hard" | "soft" | "unverified">> = {
  NONCE_UNKNOWN: "hard",
  NONCE_REUSED: "hard",
  NONCE_EXPIRED: "hard",
  HASH_MISMATCH: "hard",
  SIGNATURE_INVALID: "hard",
  COUNTER_REGRESSED: "hard",
  KEY_UNKNOWN: "hard",
  TOKEN_EXPIRED: "hard",
  ENVIRONMENT_MISMATCH: "hard",
  APP_UNRECOGNIZED: "soft",
  DEVICE_INTEGRITY_LOW: "soft",
  UNSUPPORTED_DEVICE: "unverified",
};

const HARD_REASONS: ReadonlySet<ReasonCode> = new Set(
  (Object.keys(REASON_CLASS) as ReasonCode[]).filter((r) => REASON_CLASS[r] === "hard"),
);

export type DeviceLevel = "strong" | "standard" | "basic" | "none" | "unverified";

export type AppLevel = "genuine" | "unrecognized" | "unknown";

export interface PolicyRequirements {
  app?: AppLevel;
  device?: DeviceLevel[];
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
  // Duck type, not instanceof: two installed copies of @attest-toolkit/core must work.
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

export function evaluatePolicy(verdict: Verdict, config: PolicyConfig): PolicyAction {
  if (verdict.reasons.some((reason) => HARD_REASONS.has(reason))) {
    return "deny";
  }

  if (verdict.device === "unverified") {
    return config.onUnverified;
  }

  // An untrusted verdict carries no valid proof: onFail never admits it.
  if (!verdict.trusted) {
    return "deny";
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
