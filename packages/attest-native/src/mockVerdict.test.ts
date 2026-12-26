import { evaluatePolicy, require as policy, verdictSchema } from "@attest-toolkit/core";
import { expect, it } from "vitest";
import { MOCK_VERDICTS, mockVerdictHeader } from "./mockVerdict";

// The bank-server policy.
const strict = policy({ app: "genuine", device: ["strong", "standard"] })
  .onUnverified("step-up")
  .onFail("step-up")
  .build();

const cases = [
  ["trusted", "allow", []],
  ["unrecognized-app", "step-up", ["APP_UNRECOGNIZED"]],
  ["untrusted", "deny", ["SIGNATURE_INVALID"]],
  ["key-unknown", "deny", ["KEY_UNKNOWN"]],
] as const;

it.each(cases)("%s gives %s", (name, action, reasons) => {
  for (const platform of ["ios", "android"] as const) {
    const v = verdictSchema.parse(JSON.parse(mockVerdictHeader(name, platform)));
    expect(v.platform).toBe(platform);
    expect(v.reasons).toEqual(reasons);
    expect(evaluatePolicy(v, strict)).toBe(action);
  }
});

it("every name is covered above", () => {
  expect(MOCK_VERDICTS).toEqual(cases.map(([name]) => name));
});
