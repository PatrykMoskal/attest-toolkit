import {
  ATTEST_HEADERS,
  evaluatePolicy,
  unverifiedVerdict,
  verdictSchema,
  type AttestStore,
  type PolicyConfig,
  type ReasonCode,
  type Verdict,
} from "attest-core";
import {
  verifyIosAssertion,
  type AppleVerifyHooks,
} from "attest-apple";
import {
  verifyAndroidToken,
  type GoogleDecodeHooks,
  type GoogleVerifierConfig,
} from "attest-google";
import type { AttestServerConfig } from "attest-core";
import { appleVerifierConfig } from "./apple-config.js";

export interface VerifyRequestInput {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  bodyBytes: Uint8Array;
}

function header(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const v = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(v)) {
    return v[0];
  }
  return v;
}

export async function verifyAttestedRequest(
  deps: {
    store: AttestStore;
    config: AttestServerConfig;
    appleHooks?: AppleVerifyHooks;
    googleHooks?: GoogleDecodeHooks;
    googleConfig?: GoogleVerifierConfig;
  },
  input: VerifyRequestInput,
): Promise<{ verdict: Verdict; consumeError?: ReasonCode }> {
  const platform = header(input.headers, ATTEST_HEADERS.platform);

  if (platform === "unverified" || !platform) {
    return { verdict: unverifiedVerdict() };
  }

  const nonce = header(input.headers, ATTEST_HEADERS.nonce);
  if (!nonce) {
    return {
      verdict: failVerdict(platform, "NONCE_UNKNOWN"),
      consumeError: "NONCE_UNKNOWN",
    };
  }

  const consume = await deps.store.consumeNonce(nonce);
  if (consume !== "ok") {
    const reason: ReasonCode =
      consume === "unknown"
        ? "NONCE_UNKNOWN"
        : consume === "reused"
          ? "NONCE_REUSED"
          : "NONCE_EXPIRED";
    return { verdict: failVerdict(platform, reason), consumeError: reason };
  }

  if (deps.config.mode === "mock") {
    const mockHeader = header(input.headers, ATTEST_HEADERS.mockVerdict);
    if (mockHeader) {
      return {
        verdict: parseMockVerdict(platform, mockHeader),
      };
    }
  }

  if (platform === "ios" && deps.appleHooks) {
    const keyId = header(input.headers, ATTEST_HEADERS.keyId);
    const assertion = header(input.headers, ATTEST_HEADERS.assertion);
    if (!keyId || !assertion) {
      return { verdict: failVerdict("ios", "SIGNATURE_INVALID") };
    }
    const key = await deps.store.getKey(keyId);
    if (!key) {
      return { verdict: failVerdict("ios", "KEY_UNKNOWN") };
    }
    const appleConfig = appleVerifierConfig(deps.config);
    const result = await verifyIosAssertion(deps.appleHooks, appleConfig, {
      assertionB64: assertion,
      publicKey: key.publicKey,
      keyId,
      method: input.method,
      path: input.path,
      nonce,
      bodyBytes: input.bodyBytes,
      storedCounter: key.counter,
    });
    if (!result.ok) {
      return {
        verdict:
          result.verdict ??
          failVerdict("ios", result.reason, keyId),
      };
    }
    const updated = await deps.store.compareAndSetCounter(
      keyId,
      key.counter,
      result.nextCounter,
    );
    if (!updated) {
      return {
        verdict: failVerdict("ios", "COUNTER_REGRESSED", keyId),
      };
    }
    return {
      verdict: { ...result.verdict, keyId },
    };
  }

  if (platform === "android" && deps.googleHooks && deps.googleConfig) {
    const token = header(input.headers, ATTEST_HEADERS.token);
    if (!token) {
      return { verdict: failVerdict("android", "SIGNATURE_INVALID") };
    }
    const result = await verifyAndroidToken(
      deps.googleHooks,
      deps.googleConfig,
      {
        token,
        method: input.method,
        path: input.path,
        nonce,
        bodyBytes: input.bodyBytes,
      },
    );
    return { verdict: result.verdict };
  }

  // No usable proof (unknown platform, or hooks not configured): never do
  // better than a request that omits the header, so route to onUnverified.
  return {
    verdict: unverifiedVerdict(platform === "android" ? "android" : "ios"),
  };
}

export function failVerdict(
  platform: string,
  reason: ReasonCode,
  keyId?: string,
): Verdict {
  return {
    trusted: false,
    platform: platform === "android" ? "android" : "ios",
    app: "unknown",
    device: "none",
    risk: "high",
    reasons: [reason],
    keyId,
    raw: null,
  };
}

function parseMockVerdict(platform: string, raw: string): Verdict {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return failVerdict(platform, "SIGNATURE_INVALID");
  }
  const parsed = verdictSchema.safeParse(json);
  if (!parsed.success) {
    return failVerdict(platform, "SIGNATURE_INVALID");
  }
  return {
    ...parsed.data,
    raw: parsed.data.raw ?? null,
    platform: platform === "android" ? "android" : "ios",
  };
}

export function applyPolicy(
  verdict: Verdict,
  policy: PolicyConfig,
): import("attest-core").PolicyAction {
  return evaluatePolicy(verdict, policy);
}