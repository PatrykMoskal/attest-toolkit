import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AppleVerifyHooks } from "@attest-toolkit/apple";
import type { GoogleDecodeHooks, PlayIntegrityPayload } from "@attest-toolkit/google";

type Failed = { error: string };

/** B6: one verifier call, as written to ATTEST_RECORD_DIR (development only). */
export type DeviceRecord =
  | {
      kind: "ios-attestation";
      recordedAt: string;
      input: {
        attestationB64: string;
        challengeB64: string;
        keyId: string;
        bundleIdentifier: string;
        teamIdentifier: string;
        allowDevelopmentEnvironment: boolean;
        allowedValidationCategories: number[];
      };
      result: { publicKey: string; environment: string; validationCategory?: number } | Failed;
    }
  | {
      kind: "ios-assertion";
      recordedAt: string;
      input: {
        assertionB64: string;
        payloadB64: string;
        publicKey: string;
        bundleIdentifier: string;
        teamIdentifier: string;
      };
      result: { signCount: number } | Failed;
    }
  | {
      // D1: the decoded payload only; the encrypted token cannot be replayed offline.
      kind: "android-token";
      recordedAt: string;
      result: { payload: PlayIntegrityPayload } | Failed;
    };

let seq = 0;

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const unwrap = <T>(outcome: Failed | { value: T }): T | Failed =>
  "value" in outcome ? outcome.value : outcome;
const describeError = (err: unknown) =>
  err instanceof Error ? `${err.name}: ${err.message}` : "unknown";

async function write(dir: string, at: Date, build: () => DeviceRecord): Promise<void> {
  try {
    const rec = build();
    const file = join(dir, `${rec.kind}-${at.getTime()}-${seq++}.json`);
    await writeFile(file, `${JSON.stringify(rec, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  } catch {
    // Recording never changes a response. Never log the path.
    console.error("attest record write failed");
  }
}

/** Runs `call`, records its outcome with `toRecord`, and returns or rethrows the original outcome. */
async function recorded<T>(
  dir: string,
  now: () => Date,
  call: () => Promise<T>,
  toRecord: (recordedAt: string, outcome: Failed | { value: T }) => DeviceRecord,
): Promise<T> {
  const at = now();
  let result: T;
  try {
    result = await call();
  } catch (err) {
    await write(dir, at, () => toRecord(at.toISOString(), { error: describeError(err) }));
    throw err;
  }
  // Do not await: recording must not delay verifier freshness checks (e.g. Android TOKEN_EXPIRED).
  void write(dir, at, () => toRecord(at.toISOString(), { value: result }));
  return result;
}

export function recordAppleHooks(
  hooks: AppleVerifyHooks,
  dir: string,
  now: () => Date = () => new Date(),
): AppleVerifyHooks {
  return {
    verifyAttestation: (input) =>
      recorded(
        dir,
        now,
        () => hooks.verifyAttestation(input),
        (recordedAt, outcome) => ({
          kind: "ios-attestation",
          recordedAt,
          input: {
            attestationB64: b64(input.attestation),
            challengeB64: b64(input.challenge),
            keyId: input.keyId,
            bundleIdentifier: input.bundleIdentifier,
            teamIdentifier: input.teamIdentifier,
            allowDevelopmentEnvironment: input.allowDevelopmentEnvironment,
            allowedValidationCategories: input.allowedValidationCategories,
          },
          result: unwrap(outcome),
        }),
      ),
    verifyAssertion: (input) =>
      recorded(
        dir,
        now,
        () => hooks.verifyAssertion(input),
        (recordedAt, outcome) => ({
          kind: "ios-assertion",
          recordedAt,
          input: {
            assertionB64: b64(input.assertion),
            payloadB64: b64(input.payload),
            publicKey: input.publicKey,
            bundleIdentifier: input.bundleIdentifier,
            teamIdentifier: input.teamIdentifier,
          },
          result: unwrap(outcome),
        }),
      ),
  };
}

export function recordGoogleHooks(
  hooks: GoogleDecodeHooks,
  dir: string,
  now: () => Date = () => new Date(),
): GoogleDecodeHooks {
  return {
    ...(hooks.packageName !== undefined ? { packageName: hooks.packageName } : {}),
    decodeToken: (token) =>
      recorded(
        dir,
        now,
        () => hooks.decodeToken(token),
        (recordedAt, outcome) => ({
          kind: "android-token",
          recordedAt,
          result: "value" in outcome ? { payload: outcome.value } : outcome,
        }),
      ),
  };
}
