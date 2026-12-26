/** Mock mode only: which verdict the mock server receives. */
export type AttestMockVerdict = "trusted" | "unrecognized-app" | "untrusted" | "key-unknown";

const failed = { trusted: false, app: "unknown", device: "none", risk: "high" };
const VERDICTS: Record<AttestMockVerdict, object> = {
  trusted: { trusted: true, app: "genuine", device: "strong", risk: "low", reasons: [] },
  "unrecognized-app": {
    trusted: true,
    app: "unrecognized",
    device: "strong",
    risk: "low",
    reasons: ["APP_UNRECOGNIZED"],
  },
  untrusted: { ...failed, reasons: ["SIGNATURE_INVALID"] },
  "key-unknown": { ...failed, reasons: ["KEY_UNKNOWN"] },
};

export const MOCK_VERDICTS = Object.keys(VERDICTS) as readonly AttestMockVerdict[];

/** The `X-Attest-Mock-Verdict` value for a verdict name. */
export function mockVerdictHeader(name: AttestMockVerdict, platform: "ios" | "android"): string {
  return JSON.stringify({ ...VERDICTS[name], platform, raw: {} });
}
