import {
  computeClientHash,
  encodeClientHashBase64,
  type ReasonCode,
  type Verdict,
} from "attest-core";

export interface PlayIntegrityPayload {
  requestDetails?: {
    requestPackageName?: string;
    requestHash?: string;
    nonce?: string;
    timestampMillis?: string;
  };
  appIntegrity?: {
    appRecognitionVerdict?: string;
    packageName?: string;
  };
  deviceIntegrity?: {
    deviceRecognitionVerdict?: string[];
  };
  accountDetails?: {
    appLicensingVerdict?: string;
  };
}

export interface GoogleDecodeHooks {
  decodeToken: (token: string) => Promise<PlayIntegrityPayload>;
}

export interface GoogleVerifierConfig {
  packageName: string;
  cloudProjectNumber: string;
}

function mapDevice(
  verdicts?: string[],
): Verdict["device"] {
  if (!verdicts?.length) {
    return "none";
  }
  if (verdicts.includes("MEETS_STRONG_INTEGRITY")) {
    return "strong";
  }
  if (verdicts.includes("MEETS_DEVICE_INTEGRITY")) {
    return "standard";
  }
  if (verdicts.includes("MEETS_BASIC_INTEGRITY")) {
    return "basic";
  }
  return "none";
}

function mapApp(appVerdict?: string): Verdict["app"] {
  if (appVerdict === "PLAY_RECOGNIZED") {
    return "genuine";
  }
  if (appVerdict === "UNRECOGNIZED_VERSION") {
    return "unrecognized";
  }
  return "unknown";
}

export async function verifyAndroidToken(
  hooks: GoogleDecodeHooks,
  config: GoogleVerifierConfig,
  input: {
    token: string;
    method: string;
    path: string;
    nonce: string;
    bodyBytes: Uint8Array;
  },
): Promise<
  | { ok: true; verdict: Verdict }
  | { ok: false; reason: ReasonCode; verdict: Verdict }
> {
  const clientHash = await computeClientHash(
    input.method,
    input.path,
    input.nonce,
    input.bodyBytes,
  );
  const expectedRequestHash = encodeClientHashBase64(clientHash);

  let payload: PlayIntegrityPayload;
  try {
    payload = await hooks.decodeToken(input.token);
  } catch {
    return {
      ok: false,
      reason: "SIGNATURE_INVALID",
      verdict: failedVerdict(null),
    };
  }

  const reasons: ReasonCode[] = [];
  const requestHash = payload.requestDetails?.requestHash;
  if (requestHash !== expectedRequestHash) {
    reasons.push("HASH_MISMATCH");
  }

  if (
    payload.appIntegrity?.packageName !== config.packageName ||
    payload.requestDetails?.requestPackageName !== config.packageName
  ) {
    reasons.push("APP_UNRECOGNIZED");
  }

  const device = mapDevice(payload.deviceIntegrity?.deviceRecognitionVerdict);
  if (device === "none" || device === "basic") {
    reasons.push("DEVICE_INTEGRITY_LOW");
  }

  const app = mapApp(payload.appIntegrity?.appRecognitionVerdict);
  const trusted = reasons.length === 0;

  const verdict: Verdict = {
    trusted,
    platform: "android",
    app,
    device,
    risk: trusted ? "low" : reasons.includes("HASH_MISMATCH") ? "high" : "medium",
    reasons,
    raw: payload,
  };

  if (!trusted) {
    const reason = reasons[0] ?? "SIGNATURE_INVALID";
    return { ok: false, reason, verdict };
  }

  return { ok: true, verdict };
}

function failedVerdict(raw: unknown): Verdict {
  return {
    trusted: false,
    platform: "android",
    app: "unknown",
    device: "none",
    risk: "high",
    reasons: ["SIGNATURE_INVALID"],
    raw,
  };
}

export function createPlayIntegrityDecodeHooks(
  decode: (token: string) => Promise<PlayIntegrityPayload>,
): GoogleDecodeHooks {
  return { decodeToken: decode };
}