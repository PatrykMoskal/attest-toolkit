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

/** K9: what a nonce was issued for. A nonce works only for its purpose. */
export type NoncePurpose = "attest" | "assert";

/** K11: the stored App Attest key. */
export interface AttestKeyRecord {
  publicKey: string;
  counter: number;
  environment: "development" | "production";
  /** Apple validation category (A5). */
  validationCategory?: number;
  /** Epoch milliseconds. */
  createdAt: number;
}

export interface AttestStore {
  putNonce(nonce: string, ttlSec: number, purpose: NoncePurpose): Promise<void>;
  /**
   * Atomic. A purpose mismatch returns "unknown" and does not consume the nonce.
   */
  consumeNonce(nonce: string, purpose: NoncePurpose): Promise<ConsumeNonceResult>;
  /** Atomic. true = created; false = keyId already exists (never overwritten). */
  saveKey(keyId: string, record: AttestKeyRecord): Promise<boolean>;
  getKey(keyId: string): Promise<AttestKeyRecord | null>;
  /**
   * K10: atomically set counter = max(stored, next). false only when the key
   * does not exist. Replay is blocked by the single-use nonce; the regression
   * check compares against the counter read by getKey.
   */
  advanceCounter(keyId: string, next: number): Promise<boolean>;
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
