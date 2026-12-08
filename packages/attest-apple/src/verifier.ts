import {
  concatClientHashPayload,
  type ReasonCode,
  type Verdict,
} from "attest-core";

export interface AppleVerifierConfig {
  appIds: string[];
  bundleIdentifier: string;
  teamIdentifier: string;
  allowDevelopmentEnvironment: boolean;
}

export interface AppleVerifyHooks {
  verifyAttestation: (input: {
    attestation: Uint8Array;
    challenge: Uint8Array;
    keyId: string;
    bundleIdentifier: string;
    teamIdentifier: string;
    allowDevelopmentEnvironment: boolean;
  }) => Promise<{ publicKey: string; environment: string }>;
  verifyAssertion: (input: {
    assertion: Uint8Array;
    payload: Uint8Array;
    publicKey: string;
    bundleIdentifier: string;
    teamIdentifier: string;
  }) => Promise<{ signCount: number }>;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = Buffer.from(b64, "base64");
  return new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength);
}

export async function verifyIosAttestation(
  hooks: AppleVerifyHooks,
  config: AppleVerifierConfig,
  input: {
    attestationB64: string;
    challenge: string;
    keyId: string;
  },
): Promise<
  | { ok: true; publicKey: string; environment: string }
  | { ok: false; reason: ReasonCode }
> {
  try {
    const attestation = b64ToBytes(input.attestationB64);
    const challenge = new TextEncoder().encode(input.challenge);
    const result = await hooks.verifyAttestation({
      attestation,
      challenge,
      keyId: input.keyId,
      bundleIdentifier: config.bundleIdentifier,
      teamIdentifier: config.teamIdentifier,
      allowDevelopmentEnvironment: config.allowDevelopmentEnvironment,
    });
    if (
      !config.allowDevelopmentEnvironment &&
      result.environment === "development"
    ) {
      return { ok: false, reason: "ENVIRONMENT_MISMATCH" };
    }
    return {
      ok: true,
      publicKey: result.publicKey,
      environment: result.environment,
    };
  } catch {
    return { ok: false, reason: "SIGNATURE_INVALID" };
  }
}

export async function verifyIosAssertion(
  hooks: AppleVerifyHooks,
  config: AppleVerifierConfig,
  input: {
    assertionB64: string;
    publicKey: string;
    keyId: string;
    method: string;
    path: string;
    nonce: string;
    bodyBytes: Uint8Array;
    storedCounter: number;
    environment?: string;
  },
): Promise<
  | { ok: true; verdict: Verdict; nextCounter: number }
  | { ok: false; reason: ReasonCode; verdict?: Verdict }
> {
  const payload = concatClientHashPayload(
    input.method,
    input.path,
    input.nonce,
    input.bodyBytes,
  );

  let signCount: number;
  try {
    const assertion = b64ToBytes(input.assertionB64);
    const result = await hooks.verifyAssertion({
      assertion,
      payload,
      publicKey: input.publicKey,
      bundleIdentifier: config.bundleIdentifier,
      teamIdentifier: config.teamIdentifier,
    });
    signCount = result.signCount;
  } catch {
    return { ok: false, reason: "SIGNATURE_INVALID" };
  }

  const environment = input.environment ?? "production";

  if (signCount <= input.storedCounter) {
    return {
      ok: false,
      reason: "COUNTER_REGRESSED",
      verdict: baseVerdict(environment, input.keyId, ["COUNTER_REGRESSED"]),
    };
  }

  if (
    !config.allowDevelopmentEnvironment &&
    environment === "development"
  ) {
    return {
      ok: false,
      reason: "ENVIRONMENT_MISMATCH",
      verdict: baseVerdict(environment, input.keyId, ["ENVIRONMENT_MISMATCH"]),
    };
  }

  const verdict = baseVerdict(environment, input.keyId, []);
  verdict.trusted = true;
  verdict.risk = "low";
  return { ok: true, verdict, nextCounter: signCount };
}

function baseVerdict(
  environment: string,
  keyId: string,
  extraReasons: ReasonCode[],
): Verdict {
  const app =
    environment === "production" ? "genuine" : ("unknown" as const);
  return {
    trusted: false,
    platform: "ios",
    app,
    device: "strong",
    risk: "high",
    reasons: extraReasons,
    keyId,
    raw: { environment },
  };
}

export function createNodeAppAttestHooks(): AppleVerifyHooks {
  return {
    async verifyAttestation(input) {
      const { verifyAttestation } = await import("node-app-attest");
      const result = verifyAttestation({
        attestation: input.attestation,
        challenge: input.challenge,
        keyId: input.keyId,
        bundleIdentifier: input.bundleIdentifier,
        teamIdentifier: input.teamIdentifier,
        allowDevelopmentEnvironment: input.allowDevelopmentEnvironment,
      });
      return {
        publicKey: result.publicKey,
        environment: result.environment,
      };
    },
    async verifyAssertion(input) {
      const { verifyAssertion } = await import("node-app-attest");
      const result = verifyAssertion({
        assertion: input.assertion,
        payload: input.payload,
        publicKey: input.publicKey,
        bundleIdentifier: input.bundleIdentifier,
        teamIdentifier: input.teamIdentifier,
        // 0 so the library checks signature + app ID only; verifyIosAssertion owns COUNTER_REGRESSED.
        signCount: 0,
      });
      return { signCount: result.signCount };
    },
  };
}