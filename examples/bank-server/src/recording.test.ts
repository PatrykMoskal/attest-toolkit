import { mkdtemp, readdir, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppleVerifyHooks } from "@attest-toolkit/apple";
import { AttestDependencyError } from "@attest-toolkit/core";
import type { GoogleDecodeHooks, PlayIntegrityPayload } from "@attest-toolkit/google";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordAppleHooks, recordGoogleHooks, type DeviceRecord } from "./recording.js";

const now = () => new Date("2026-12-12T10:00:00.000Z");

async function waitForRecordFiles(dir: string, count: number): Promise<void> {
  await vi.waitFor(async () => {
    expect((await readdir(dir)).length).toBe(count);
  });
}

async function records(dir: string): Promise<Array<{ file: string; rec: DeviceRecord }>> {
  const files = (await readdir(dir)).sort();
  return Promise.all(
    files.map(async (file) => ({
      file,
      rec: JSON.parse(await readFile(join(dir, file), "utf8")) as DeviceRecord,
    })),
  );
}

function appleHooks(overrides: Partial<AppleVerifyHooks> = {}): AppleVerifyHooks {
  return {
    verifyAttestation: async () => ({
      publicKey: "PK",
      environment: "development",
      validationCategory: 3,
    }),
    verifyAssertion: async () => ({ signCount: 7 }),
    ...overrides,
  };
}

const attestationInput = {
  attestation: new Uint8Array([0, 1, 2, 255]),
  challenge: new Uint8Array([9, 8, 7]),
  keyId: "key-1",
  bundleIdentifier: "com.bankhost",
  teamIdentifier: "TEAM123456",
  allowDevelopmentEnvironment: true,
  allowedValidationCategories: [3, 4],
};

describe("recordAppleHooks / recordGoogleHooks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("records an attestation input and result and returns the inner result", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rec-"));
    const inner = appleHooks();
    const innerResult = await inner.verifyAttestation(attestationInput);
    const result = await recordAppleHooks(inner, dir, now).verifyAttestation(attestationInput);
    expect(result).toEqual(innerResult);

    await waitForRecordFiles(dir, 1);
    const [only, ...rest] = await records(dir);
    expect(rest).toHaveLength(0);
    expect(only?.file).toMatch(/^ios-attestation-\d+-\d+\.json$/);
    expect((await stat(join(dir, only!.file))).mode & 0o777).toBe(0o600);
    const rec = only?.rec as Extract<DeviceRecord, { kind: "ios-attestation" }>;
    expect(rec.kind).toBe("ios-attestation");
    expect(rec.recordedAt).toBe("2026-12-12T10:00:00.000Z");
    expect(Buffer.from(rec.input.attestationB64, "base64")).toEqual(
      Buffer.from(attestationInput.attestation),
    );
    expect(Buffer.from(rec.input.challengeB64, "base64")).toEqual(
      Buffer.from(attestationInput.challenge),
    );
    expect(rec.input).toMatchObject({
      keyId: "key-1",
      bundleIdentifier: "com.bankhost",
      teamIdentifier: "TEAM123456",
      allowDevelopmentEnvironment: true,
      allowedValidationCategories: [3, 4],
    });
    expect(rec.result).toEqual({
      publicKey: "PK",
      environment: "development",
      validationCategory: 3,
    });
  });

  it("records an assertion and returns signCount", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rec-"));
    const payload = new TextEncoder().encode('POST\n/transfer\nn\n{"amount":10}é');
    const result = await recordAppleHooks(appleHooks(), dir, now).verifyAssertion({
      assertion: new Uint8Array([1, 2, 3]),
      payload,
      publicKey: "PK",
      bundleIdentifier: "com.bankhost",
      teamIdentifier: "TEAM123456",
    });
    expect(result).toEqual({ signCount: 7 });
    await waitForRecordFiles(dir, 1);
    const [only] = await records(dir);
    const rec = only?.rec as Extract<DeviceRecord, { kind: "ios-assertion" }>;
    expect(rec.kind).toBe("ios-assertion");
    expect(Buffer.from(rec.input.payloadB64, "base64")).toEqual(Buffer.from(payload));
    expect(Buffer.from(rec.input.assertionB64, "base64")).toEqual(Buffer.from([1, 2, 3]));
    expect(rec.result).toEqual({ signCount: 7 });
  });

  it("records the decoded Android payload and never the token", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rec-"));
    const payload = {
      requestDetails: { requestPackageName: "com.bankhost", timestampMillis: "1" },
    } as PlayIntegrityPayload;
    const inner: GoogleDecodeHooks = {
      packageName: "com.bankhost",
      decodeToken: async () => payload,
    };
    const wrapped = recordGoogleHooks(inner, dir, now);
    expect(wrapped.packageName).toBe("com.bankhost");
    await expect(wrapped.decodeToken("SECRET-TOKEN-abc")).resolves.toEqual(payload);

    await waitForRecordFiles(dir, 1);
    const files = await readdir(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^android-token-\d+-\d+\.json$/);
    const text = await readFile(join(dir, files[0] as string), "utf8");
    expect(text).not.toContain("SECRET-TOKEN-abc");
    const rec = JSON.parse(text) as Extract<DeviceRecord, { kind: "android-token" }>;
    expect(rec.result).toEqual({ payload });
  });

  it("rethrows the same error object and records it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rec-"));
    const err = new AttestDependencyError("quota");
    const inner = appleHooks({
      verifyAttestation: async () => {
        throw err;
      },
    });
    await expect(
      recordAppleHooks(inner, dir, now).verifyAttestation(attestationInput),
    ).rejects.toBe(err);
    const [only] = await records(dir);
    const result = only?.rec.result as { error: string };
    expect(result.error).toMatch(/^AttestDependencyError: quota/);
  });

  it("an unwritable directory does not change the result and logs without the path", async () => {
    const base = await mkdtemp(join(tmpdir(), "rec-"));
    const dir = join(base, "missing", "deeper");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await recordAppleHooks(appleHooks(), dir, now).verifyAttestation(
      attestationInput,
    );
    expect(result.publicKey).toBe("PK");
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    for (const arg of log.mock.calls.flat()) expect(String(arg)).not.toContain(dir);
  });
});
