import type { AttestServerConfig, PolicyAction, ReasonCode, Verdict } from "@attest-toolkit/core";
import type { Request } from "express";

export interface AttestRequest extends Request {
  attest?: {
    verdict: Verdict;
    policyAction: PolicyAction;
    rawBody: Uint8Array;
  };
  attestRawBody?: Uint8Array;
}

export interface AttestMiddlewareDeps {
  store: import("@attest-toolkit/core").AttestStore;
  config: AttestServerConfig;
  /** iOS verifier. Needs `config.apple`. */
  appleHooks?: import("@attest-toolkit/apple").AppleVerifyHooks;
  /** Android verifier. Needs `config.google`. */
  googleHooks?: import("@attest-toolkit/google").GoogleDecodeHooks;
  rateLimit?: RateLimiter;
  /**
   * Called once per internal failure: a store or dependency error
   * (`dependency_failed`) or a verifier hook throw (`proof_rejected`).
   * Never changes the HTTP outcome; the cause is never sent to the client.
   */
  onError?: import("./async-errors.js").OnAttestError;
  /** O1: called once per request that reaches a policy decision. Never changes the HTTP outcome. */
  onVerdict?: (event: AttestVerdictEvent) => void;
}

export interface AttestVerdictEvent {
  /** `req.baseUrl + route path`, e.g. "/api/transfer". */
  route: string;
  platform: "ios" | "android" | "unverified";
  action: PolicyAction;
  reasons: ReasonCode[];
  keyId?: string;
  latencyMs: number;
}

export interface RateLimiter {
  /** Count one hit for `key` in a fixed window of `windowSec`. `true` means allowed. */
  hit(key: string, limit: number, windowSec: number): Promise<boolean>;
}
