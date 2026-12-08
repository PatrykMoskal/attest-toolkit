import type { z } from "zod";
import type { attestServerConfigSchema } from "./schemas.js";

export type ReasonCode =
  | "NONCE_UNKNOWN"
  | "NONCE_REUSED"
  | "NONCE_EXPIRED"
  | "HASH_MISMATCH"
  | "SIGNATURE_INVALID"
  | "COUNTER_REGRESSED"
  | "KEY_UNKNOWN"
  | "APP_UNRECOGNIZED"
  | "DEVICE_INTEGRITY_LOW"
  | "TOKEN_EXPIRED"
  | "ENVIRONMENT_MISMATCH"
  | "UNSUPPORTED_DEVICE";

export type Verdict = {
  trusted: boolean;
  platform: "ios" | "android";
  app: "genuine" | "unrecognized" | "unknown";
  device: "strong" | "standard" | "basic" | "none" | "unverified";
  risk: "low" | "medium" | "high";
  reasons: ReasonCode[];
  keyId?: string;
  raw: unknown;
};

export type AttestPlatform = "ios" | "android" | "unverified";

export type PolicyAction = "allow" | "step-up" | "deny";

export type ConsumeNonceResult = "ok" | "unknown" | "reused" | "expired";

export interface AttestStore {
  putNonce(nonce: string, ttlSec: number): Promise<void>;
  consumeNonce(nonce: string): Promise<ConsumeNonceResult>;
  saveKey(
    keyId: string,
    publicKey: string,
    counter: number,
  ): Promise<void>;
  getKey(
    keyId: string,
  ): Promise<{ publicKey: string; counter: number } | null>;
  compareAndSetCounter(
    keyId: string,
    expectedMax: number,
    next: number,
  ): Promise<boolean>;
}

export type AttestServerMode = "mock" | "real";

/** K12 config as written by the app (defaults optional). */
export type AttestServerConfig = z.input<typeof attestServerConfigSchema>;

/** K12 config after `resolveServerConfig`: defaults applied, apple.appIds merged. */
export type ResolvedAttestServerConfig = z.output<typeof attestServerConfigSchema>;

export const ATTEST_HEADERS = {
  platform: "X-Attest-Platform",
  nonce: "X-Attest-Nonce",
  keyId: "X-Attest-Key-Id",
  assertion: "X-Attest-Assertion",
  token: "X-Attest-Token",
  mockVerdict: "X-Attest-Mock-Verdict",
} as const;