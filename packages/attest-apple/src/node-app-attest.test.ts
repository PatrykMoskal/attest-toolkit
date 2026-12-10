import { computeClientHash } from "@attest-toolkit/core";
import { describe, expect, it } from "vitest";
import { createFakeDevice } from "./testing/fake-device.js";
import { createNodeAppAttestHooks, verifyIosAssertion } from "./verifier.js";

const TEAM = "TEAM123";
const BUNDLE = "com.example.bank";
const METHOD = "POST";
const PATH = "/transfer?amount=5";
const NONCE = "n1";

const utf8 = (s: string) => new TextEncoder().encode(s);

const config = {
  appIds: [`${TEAM}.${BUNDLE}`],
  allowDevelopmentEnvironment: false,
  allowedValidationCategories: [4],
};

async function run(opts: {
  deviceTeam?: string;
  signedBody?: string;
  serverBody?: string;
  deviceCounter: number;
  storedCounter: number;
  appIds?: string[];
}) {
  const device = createFakeDevice(opts.deviceTeam ?? TEAM, BUNDLE);
  // iOS signs SHA-256 of the canonical client data (AttestModule.swift).
  const clientDataHash = await computeClientHash(
    METHOD,
    PATH,
    NONCE,
    utf8(opts.signedBody ?? '{"a":1}'),
  );
  const appIds = opts.appIds ?? config.appIds;
  return verifyIosAssertion(
    createNodeAppAttestHooks(),
    { ...config, appIds },
    {
      assertionB64: device.assert(clientDataHash, opts.deviceCounter),
      publicKey: device.publicKeyPem,
      keyId: "kid",
      method: METHOD,
      path: PATH,
      nonce: NONCE,
      bodyBytes: utf8(opts.serverBody ?? '{"a":1}'),
      storedCounter: opts.storedCounter,
    },
  );
}

describe("verifyIosAssertion with node-app-attest", () => {
  it("accepts a genuine assertion", async () => {
    const result = await run({ deviceCounter: 1, storedCounter: 0 });
    expect(result).toMatchObject({ ok: true, nextCounter: 1 });
  });

  it("rejects a tampered body", async () => {
    const result = await run({
      signedBody: '{"a":1}',
      serverBody: '{"a":2}',
      deviceCounter: 1,
      storedCounter: 0,
    });
    expect(result).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
  });

  it("reports COUNTER_REGRESSED for a lower counter", async () => {
    const result = await run({ deviceCounter: 3, storedCounter: 5 });
    expect(result).toMatchObject({ ok: false, reason: "COUNTER_REGRESSED" });
  });

  it("reports COUNTER_REGRESSED for an equal counter", async () => {
    const result = await run({ deviceCounter: 5, storedCounter: 5 });
    expect(result).toMatchObject({ ok: false, reason: "COUNTER_REGRESSED" });
  });

  it("rejects a different app id", async () => {
    const result = await run({
      deviceTeam: "OTHER",
      deviceCounter: 1,
      storedCounter: 0,
    });
    expect(result).toMatchObject({ ok: false, reason: "SIGNATURE_INVALID" });
  });

  it("accepts a device whose app ID is the second configured one", async () => {
    const result = await run({
      deviceTeam: "OTHER",
      deviceCounter: 1,
      storedCounter: 0,
      appIds: [`${TEAM}.${BUNDLE}`, `OTHER.${BUNDLE}`],
    });
    expect(result).toMatchObject({ ok: true, nextCounter: 1 });
  });
});
