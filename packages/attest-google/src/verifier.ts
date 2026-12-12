import {
  AttestDependencyError,
  computeClientHash,
  encodeClientHashBase64,
  REASON_CLASS,
  type ReasonCode,
  type Verdict,
} from "@attest-toolkit/core";

export interface PlayIntegrityPayload {
  requestDetails?: {
    requestPackageName?: string;
    requestHash?: string;
    nonce?: string;
    timestampMillis?: string | number;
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
  environmentDetails?: {
    appAccessRiskVerdict?: { appsDetected?: string[] };
  };
}

export interface GoogleDecodeHooks {
  /** M1: the package name the hooks decode for. `resolveAttestSetup` checks it against `config.google.packageName`. */
  packageName?: string;
  decodeToken: (token: string) => Promise<PlayIntegrityPayload>;
}

export interface GoogleVerifierConfig {
  packageName: string;
  cloudProjectNumber: string;
  /** Tokens older than this are rejected (TOKEN_EXPIRED). Default 60 when omitted. */
  maxTokenAgeSec?: number;
}

/** A token timestamp more than this far ahead of the server clock is rejected. */
const MAX_FUTURE_SKEW_MS = 10_000;

/** `timestampMillis` is a string in Google's JSON; accept a numeric string or a number. */
function parseTimestampMillis(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return undefined;
}

function mapDevice(verdicts?: string[]): Verdict["device"] {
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

function mapRisk(appsDetected?: string[]): Verdict["risk"] {
  const apps = appsDetected ?? [];
  if (apps.includes("UNKNOWN_CONTROLLING") || apps.includes("KNOWN_CONTROLLING")) {
    return "high";
  }
  if (apps.includes("UNKNOWN_CAPTURING") || apps.includes("KNOWN_CAPTURING")) {
    return "medium";
  }
  return "low";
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
    /** Clock override for tests. Defaults to `Date.now()`. */
    nowMs?: number;
  },
): Promise<
  | { ok: true; verdict: Verdict }
  | { ok: false; reason: ReasonCode; verdict: Verdict; error?: unknown }
> {
  // Fail closed: an absent value uses the default; a present one must be valid.
  const maxAgeSec = config.maxTokenAgeSec ?? 60;
  if (typeof maxAgeSec !== "number" || !Number.isFinite(maxAgeSec) || maxAgeSec <= 0) {
    throw new TypeError("maxTokenAgeSec must be a finite number greater than 0");
  }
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
  } catch (error) {
    // R8: a dependency failure is not a bad proof; the middleware answers 503.
    if (AttestDependencyError.is(error)) throw error;
    return {
      ok: false,
      reason: "SIGNATURE_INVALID",
      error,
      verdict: failedVerdict(null),
    };
  }
  // A custom hook may resolve null or a non-object: a bad proof, not a TypeError.
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return {
      ok: false,
      reason: "SIGNATURE_INVALID",
      error: new TypeError("@attest-toolkit/google: decodeToken did not return an object"),
      verdict: failedVerdict(null),
    };
  }

  // K4: trusted = the proof is valid and bound to this request and app.
  // Device and app levels never change it; they are soft reasons (K5).
  const reasons: ReasonCode[] = [];
  let bound = true;
  const requestHash = payload.requestDetails?.requestHash;
  if (requestHash !== expectedRequestHash) {
    reasons.push("HASH_MISMATCH");
    bound = false;
  }

  const packageMismatch =
    payload.appIntegrity?.packageName !== config.packageName ||
    payload.requestDetails?.requestPackageName !== config.packageName;
  const app = mapApp(payload.appIntegrity?.appRecognitionVerdict);
  if (packageMismatch || app === "unrecognized") {
    reasons.push("APP_UNRECOGNIZED");
  }
  if (packageMismatch) {
    bound = false;
  }

  const issuedAt = parseTimestampMillis(payload.requestDetails?.timestampMillis);
  const nowMs = input.nowMs ?? Date.now();
  if (
    issuedAt === undefined ||
    nowMs - issuedAt > maxAgeSec * 1000 ||
    issuedAt - nowMs > MAX_FUTURE_SKEW_MS
  ) {
    reasons.push("TOKEN_EXPIRED");
    bound = false;
  }

  const device = mapDevice(payload.deviceIntegrity?.deviceRecognitionVerdict);
  if (device === "none") {
    reasons.push("DEVICE_INTEGRITY_LOW");
  }

  const trusted = bound;
  const verdict: Verdict = {
    trusted,
    platform: "android",
    app,
    device,
    risk: trusted
      ? mapRisk(payload.environmentDetails?.appAccessRiskVerdict?.appsDetected)
      : "high",
    reasons,
    raw: payload,
  };

  if (!trusted) {
    const reason = reasons.find((r) => REASON_CLASS[r] === "hard") ?? "APP_UNRECOGNIZED";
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
