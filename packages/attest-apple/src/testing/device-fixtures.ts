import { verifyIosAssertion, verifyIosAttestation, type AppleVerifyHooks } from "../verifier.js";

// Test-only. The record types mirror DeviceRecord in examples/bank-server/src/recording.ts
// (successful calls only): a package must not import from an example.

export interface IosAttestationRecord {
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
  result: { publicKey: string; environment: string; validationCategory?: number };
}

export interface IosAssertionRecord {
  kind: "ios-assertion";
  recordedAt: string;
  input: {
    assertionB64: string;
    payloadB64: string;
    publicKey: string;
    bundleIdentifier: string;
    teamIdentifier: string;
  };
  result: { signCount: number };
}

/** Splits METHOD\nPATH\nNONCE\nBODY. The body may itself contain newlines. */
export function parseClientData(payloadB64: string) {
  const bytes = Buffer.from(payloadB64, "base64");
  const fields: string[] = [];
  let start = 0;
  while (fields.length < 3) {
    const end = bytes.indexOf(0x0a, start);
    if (end === -1) throw new Error("invalid client data");
    fields.push(bytes.toString("utf8", start, end));
    start = end + 1;
  }
  const [method, path, nonce] = fields as [string, string, string];
  return { method, path, nonce, bodyBytes: new Uint8Array(bytes.subarray(start)) };
}

const appIds = (input: { teamIdentifier: string; bundleIdentifier: string }) => [
  `${input.teamIdentifier}.${input.bundleIdentifier}`,
];

export function replayAttestation(
  { input }: IosAttestationRecord,
  hooks: AppleVerifyHooks,
  o: { allowDevelopmentEnvironment?: boolean; challenge?: string } = {},
) {
  return verifyIosAttestation(
    hooks,
    {
      appIds: appIds(input),
      allowDevelopmentEnvironment:
        o.allowDevelopmentEnvironment ?? input.allowDevelopmentEnvironment,
      allowedValidationCategories: input.allowedValidationCategories,
    },
    {
      attestationB64: input.attestationB64,
      challenge: o.challenge ?? Buffer.from(input.challengeB64, "base64").toString("utf8"),
      keyId: input.keyId,
    },
  );
}

export function replayAssertion(
  { input }: IosAssertionRecord,
  hooks: AppleVerifyHooks,
  o: {
    storedCounter: number;
    environment: string;
    allowDevelopmentEnvironment?: boolean;
    bodyBytes?: Uint8Array;
  },
) {
  const signed = parseClientData(input.payloadB64);
  return verifyIosAssertion(
    hooks,
    {
      appIds: appIds(input),
      allowDevelopmentEnvironment: o.allowDevelopmentEnvironment ?? true,
      allowedValidationCategories: [3, 4],
    },
    {
      ...signed,
      bodyBytes: o.bodyBytes ?? signed.bodyBytes,
      assertionB64: input.assertionB64,
      publicKey: input.publicKey,
      keyId: "recorded",
      storedCounter: o.storedCounter,
      environment: o.environment,
    },
  );
}
