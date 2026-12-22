import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  parseClientData,
  replayAssertion,
  replayAttestation,
  type IosAssertionRecord,
  type IosAttestationRecord,
} from "./testing/device-fixtures.js";
import { createFakeDevice } from "./testing/fake-device.js";
import { createNodeAppAttestHooks, type AppleVerifyHooks } from "./verifier.js";

const TEAM = "TEAM123456";
const BUNDLE = "com.bankhost";
const utf8 = (s: string) => new TextEncoder().encode(s);
const b64 = (s: string) => Buffer.from(s).toString("base64");
const hooks = createNodeAppAttestHooks();

describe("device fixture replay", () => {
  const clientData = 'POST\n/transfer\nn1\n{"a":\n"é"}';

  function syntheticAssertion(): IosAssertionRecord {
    const device = createFakeDevice(TEAM, BUNDLE);
    const hash = createHash("sha256").update(clientData).digest();
    return {
      kind: "ios-assertion",
      recordedAt: "2026-12-22T10:00:00.000Z",
      input: {
        assertionB64: device.assert(hash, 1),
        payloadB64: b64(clientData),
        publicKey: device.publicKeyPem,
        bundleIdentifier: BUNDLE,
        teamIdentifier: TEAM,
      },
      result: { signCount: 1 },
    };
  }

  it("parseClientData splits at the first three newlines only", () => {
    const got = parseClientData(b64(clientData));
    expect(got).toMatchObject({ method: "POST", path: "/transfer", nonce: "n1" });
    expect(Buffer.from(got.bodyBytes).toString("utf8")).toBe('{"a":\n"é"}');
  });

  it("parseClientData rejects data with fewer than three newlines", () => {
    expect(() => parseClientData(b64("POST\n/transfer\nn1"))).toThrow("invalid client data");
  });

  it("replays a synthetic assertion with the real verifier", async () => {
    const r = await replayAssertion(syntheticAssertion(), hooks, {
      storedCounter: 0,
      environment: "development",
    });
    expect(r).toMatchObject({ ok: true, nextCounter: 1 });
  });

  it("a changed body fails the replay", async () => {
    const r = await replayAssertion(syntheticAssertion(), hooks, {
      storedCounter: 0,
      environment: "development",
      bodyBytes: utf8("{}"),
    });
    expect(r).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
  });

  it("replayAttestation passes the recorded input to the hook", async () => {
    const rec: IosAttestationRecord = {
      kind: "ios-attestation",
      recordedAt: "2026-12-22T10:00:00.000Z",
      input: {
        attestationB64: b64("proof"),
        challengeB64: b64("nonce-1"),
        keyId: "key-1",
        bundleIdentifier: BUNDLE,
        teamIdentifier: TEAM,
        allowDevelopmentEnvironment: true,
        allowedValidationCategories: [3, 4],
      },
      result: { publicKey: "PK", environment: "development", validationCategory: 3 },
    };
    let seen: Parameters<AppleVerifyHooks["verifyAttestation"]>[0] | undefined;
    const stub: AppleVerifyHooks = {
      ...hooks,
      verifyAttestation: async (input) => {
        seen = input;
        return rec.result;
      },
    };
    expect(await replayAttestation(rec, stub)).toEqual({ ok: true, ...rec.result });
    expect(seen).toEqual({
      attestation: new Uint8Array(utf8("proof")),
      challenge: utf8("nonce-1"),
      keyId: "key-1",
      bundleIdentifier: BUNDLE,
      teamIdentifier: TEAM,
      allowDevelopmentEnvironment: true,
      allowedValidationCategories: [3, 4],
    });
  });
});

const fixturePath = (name: string) =>
  fileURLToPath(new URL(`../../../test-vectors/devices/${name}`, import.meta.url));
const attestationPath = fixturePath("ios-attestation.json");
const assertionsPath = fixturePath("ios-assertions.json");

describe.skipIf(!existsSync(attestationPath) || !existsSync(assertionsPath))(
  "E5 — recorded iOS device fixtures",
  () => {
    const load = () => ({
      attestation: JSON.parse(readFileSync(attestationPath, "utf8")) as IosAttestationRecord,
      assertions: JSON.parse(readFileSync(assertionsPath, "utf8")) as [
        IosAssertionRecord,
        IosAssertionRecord,
      ],
    });
    const development = { environment: "development" };

    it("the recorded attestation verifies with environment development", async () => {
      const { attestation, assertions } = load();
      const r = await replayAttestation(attestation, hooks);
      expect(r).toMatchObject({ ok: true, ...attestation.result, ...development });
      for (const a of assertions) expect(a.input.publicKey).toBe(attestation.result.publicKey);
    });

    it("the recorded assertions verify in order and the counter advances", async () => {
      const { assertions } = load();
      expect(assertions).toHaveLength(2);
      let storedCounter = 0;
      for (const rec of assertions) {
        const r = await replayAssertion(rec, hooks, { ...development, storedCounter });
        expect(r).toMatchObject({ ok: true, nextCounter: rec.result.signCount });
        storedCounter = rec.result.signCount;
      }
    });

    it("the recorded development key is rejected by a production config", async () => {
      const { attestation, assertions } = load();
      const production = { allowDevelopmentEnvironment: false };
      const rejected = { ok: false, reason: "ENVIRONMENT_MISMATCH" };
      expect(await replayAttestation(attestation, hooks, production)).toMatchObject(rejected);
      expect(
        await replayAssertion(assertions[0], hooks, {
          ...development,
          ...production,
          storedCounter: 0,
        }),
      ).toMatchObject(rejected);
    });

    it("a changed challenge fails the attestation", async () => {
      const r = await replayAttestation(load().attestation, hooks, { challenge: "other" });
      expect(r).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
    });

    it("a changed body fails the assertion", async () => {
      const r = await replayAssertion(load().assertions[0], hooks, {
        ...development,
        storedCounter: 0,
        bodyBytes: utf8('{"amount":99999}'),
      });
      expect(r).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
    });

    it("replaying the first assertion after the second is COUNTER_REGRESSED", async () => {
      const [first, second] = load().assertions;
      const r = await replayAssertion(first, hooks, {
        ...development,
        storedCounter: second.result.signCount,
      });
      expect(r).toMatchObject({ ok: false, reason: "COUNTER_REGRESSED" });
    });
  },
);
