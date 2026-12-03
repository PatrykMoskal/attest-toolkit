import type { PolicyAction, Verdict } from "./types.js";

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
  trusted?: boolean;
}

export interface PolicyConfig {
  requirements: PolicyRequirements;
  onUnverified: PolicyAction;
  onFail: PolicyAction;
}

class PolicyBuilder {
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

export function require(req: PolicyRequirements): PolicyBuilder {
  const builder = new PolicyBuilder();
  return builder.require(req);
}

export function evaluatePolicy(
  verdict: Verdict,
  config: PolicyConfig,
): PolicyAction {
  if (verdict.device === "unverified") {
    return config.onUnverified;
  }

  if (!verdict.trusted) {
    return config.onFail;
  }

  const { requirements } = config;

  if (requirements.trusted === true && !verdict.trusted) {
    return config.onFail;
  }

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