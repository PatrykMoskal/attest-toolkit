import type {
  AttestServerConfig,
  PolicyAction,
  Verdict,
} from "attest-core";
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
  store: import("attest-core").AttestStore;
  config: AttestServerConfig;
  appleHooks?: import("attest-apple").AppleVerifyHooks;
  googleDecode?: import("attest-google").GoogleDecodeHooks;
  rateLimit?: RateLimiter;
  /** Called once per internal failure (store or dependency error). Never changes the HTTP outcome. */
  onError?: import("./async-errors.js").OnAttestError;
}

export interface RateLimiter {
  check(key: string): Promise<boolean>;
}