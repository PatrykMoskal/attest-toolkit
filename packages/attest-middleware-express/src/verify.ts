import {
  ATTEST_HEADERS,
  evaluatePolicy,
  unverifiedVerdict,
  verdictSchema,
  type AttestStore,
  type PolicyConfig,
  type ReasonCode,
  type Verdict,
  AttestDependencyError,
} from "@attest-toolkit/core";
import type { AttestSetup } from "./setup.js";

/** R-c: apple and google are optional peers; load each once, on first use. */
function lazyPeer<T>(name: string, platform: string, load: () => Promise<T>): () => Promise<T> {
  let loaded: Promise<T> | undefined;
  return () =>
    (loaded ??= load().catch((cause: unknown) => {
      throw new AttestDependencyError(
        `${name} is not installed; install it to verify ${platform} requests`,
        { cause },
      );
    }));
}
export const loadApple = lazyPeer(
  "@attest-toolkit/apple",
  "iOS",
  () => import("@attest-toolkit/apple"),
);
const loadGoogle = lazyPeer(
  "@attest-toolkit/google",
  "Android",
  () => import("@attest-toolkit/google"),
);

// Standard API tokens are documented only as signed and encrypted. Check charset and length now;
// tighten the segment count after B6 records a real Standard token.
const TOKEN_SHAPE = /^[A-Za-z0-9_.-]{1,16384}$/;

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

/**
 * K6: the request is routed to the unverified verdict without a nonce or body
 * when no proof is claimed, the platform is unknown, or its verifier is not
 * configured. `unconfigured` names the platform to report. null = verify it.
 */
export function unverifiedRouting(
  setup: AttestSetup,
  headers: Record<string, string | string[] | undefined>,
): { unconfigured?: string } | null {
  const platform = header(headers, ATTEST_HEADERS.platform);
  if (!platform || platform === "unverified") return {};
  if (platform !== "ios" && platform !== "android") return { unconfigured: platform };
  if (setup.config.mode === "mock" && header(headers, ATTEST_HEADERS.mockVerdict)) {
    return null;
  }
  const configured = platform === "ios" ? setup.apple : setup.google;
  return configured ? null : { unconfigured: platform };
}

export async function verifyAttestedRequest(
  deps: AttestSetup & { store: AttestStore },

  input: VerifyRequestInput,
): Promise<{
  verdict: Verdict;
  consumeError?: ReasonCode;
  /** O1: what a verifier hook threw (reported as proof_rejected). */
  proofError?: unknown;
  /** S11: the claimed platform has no verifier (reported as verifier_not_configured). */
  unconfiguredPlatform?: string;
}> {
  const routed = unverifiedRouting(deps, input.headers);
  if (routed) {
    const p = header(input.headers, ATTEST_HEADERS.platform);
    return {
      verdict: unverifiedVerdict(p === "android" ? "android" : "ios"),
      ...(routed.unconfigured !== undefined ? { unconfiguredPlatform: routed.unconfigured } : {}),
    };
  }
  const platform = header(input.headers, ATTEST_HEADERS.platform) as "ios" | "android";

  const nonce = header(input.headers, ATTEST_HEADERS.nonce);
  if (!nonce) {
    return {
      verdict: failVerdict(platform, "NONCE_UNKNOWN"),
      consumeError: "NONCE_UNKNOWN",
    };
  }

  const consume = await deps.store.consumeNonce(nonce, "assert");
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

  if (platform === "ios" && deps.apple) {
    const keyId = header(input.headers, ATTEST_HEADERS.keyId);
    const assertion = header(input.headers, ATTEST_HEADERS.assertion);
    if (!keyId || !assertion) {
      return { verdict: failVerdict("ios", "SIGNATURE_INVALID") };
    }
    const key = await deps.store.getKey(keyId);
    if (!key) {
      return { verdict: failVerdict("ios", "KEY_UNKNOWN") };
    }
    const result = await (
      await loadApple()
    ).verifyIosAssertion(deps.apple.hooks, deps.apple.config, {
      assertionB64: assertion,
      publicKey: key.publicKey,
      keyId,
      method: input.method,
      path: input.path,
      nonce,
      bodyBytes: input.bodyBytes,
      storedCounter: key.counter,
      environment: key.environment,
      ...(key.validationCategory !== undefined
        ? { validationCategory: key.validationCategory }
        : {}),
    });
    if (!result.ok) {
      return {
        verdict: result.verdict ?? failVerdict("ios", result.reason, keyId),
        ...("error" in result ? { proofError: result.error } : {}),
      };
    }
    // K10: max(stored, next). Regression was checked against key.counter
    // above; false here means the key was deleted meanwhile.
    const advanced = await deps.store.advanceCounter(keyId, result.nextCounter);
    if (!advanced) {
      return { verdict: failVerdict("ios", "KEY_UNKNOWN", keyId) };
    }
    return {
      verdict: { ...result.verdict, keyId },
    };
  }

  if (platform === "android" && deps.google) {
    const token = header(input.headers, ATTEST_HEADERS.token);
    if (!token) {
      return { verdict: failVerdict("android", "SIGNATURE_INVALID") };
    }
    // I9: Google's decode quota is shared. A token with the wrong charset or
    // length is rejected without spending a decode call.
    if (!TOKEN_SHAPE.test(token)) {
      return { verdict: failVerdict("android", "SIGNATURE_INVALID") };
    }
    const result = await (
      await loadGoogle()
    ).verifyAndroidToken(deps.google.hooks, deps.google.config, {
      token,
      method: input.method,
      path: input.path,
      nonce,
      bodyBytes: input.bodyBytes,
    });
    return {
      verdict: result.verdict,
      ...(!result.ok && "error" in result ? { proofError: result.error } : {}),
    };
  }

  // No usable proof (unknown platform, or hooks not configured): never do
  // better than a request that omits the header, so route to onUnverified.
  return {
    verdict: unverifiedVerdict(platform),
    unconfiguredPlatform: platform,
  };
}

export function failVerdict(platform: string, reason: ReasonCode, keyId?: string): Verdict {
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
    // Plumbing, not a failure: a malformed mock header is just a bad proof.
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
): import("@attest-toolkit/core").PolicyAction {
  return evaluatePolicy(verdict, policy);
}
