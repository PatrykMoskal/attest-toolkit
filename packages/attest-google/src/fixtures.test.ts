import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { PlayIntegrityPayload } from "./verifier.js";
import { verifyAndroidToken } from "./verifier.js";

const fixturePath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../test-vectors/devices/android-token.json",
);

type AndroidDeviceFixture = {
  recordedAt: string;
  packageName: string;
  cloudProjectNumber: string;
  verify: {
    method: "POST";
    path: string;
    nonce: string;
    bodyB64: string;
  };
  payload: PlayIntegrityPayload;
  expected: {
    ok: boolean;
    trusted: boolean;
    app: string;
    device: string;
    reasons: string[];
  };
};

const fixture = existsSync(fixturePath)
  ? (JSON.parse(readFileSync(fixturePath, "utf8")) as AndroidDeviceFixture)
  : null;

async function run(fx: AndroidDeviceFixture, payload: PlayIntegrityPayload, nowMs?: number) {
  const bodyBytes = Buffer.from(fx.verify.bodyB64, "base64");
  return verifyAndroidToken(
    { decodeToken: async () => payload },
    {
      packageName: fx.packageName,
      cloudProjectNumber: fx.cloudProjectNumber,
      maxTokenAgeSec: 60,
    },
    {
      token: "fixture",
      method: fx.verify.method,
      path: fx.verify.path,
      nonce: fx.verify.nonce,
      bodyBytes,
      nowMs,
    },
  );
}

describe.skipIf(!fixture)("E5 — recorded Android device fixture", () => {
  const fx = fixture!;

  it("maps the recorded payload to the expected verdict", async () => {
    const r = await run(fx, fx.payload);
    expect(r.ok).toBe(fx.expected.ok);
    expect(r.verdict.trusted).toBe(fx.expected.trusted);
    expect(r.verdict.app).toBe(fx.expected.app);
    expect(r.verdict.device).toBe(fx.expected.device);
    expect(r.verdict.reasons).toEqual(fx.expected.reasons);
  });

  it("is TOKEN_EXPIRED 61 s after recordedAt", async () => {
    const at = Date.parse(fx.recordedAt);
    const r = await run(fx, fx.payload, at + 61_000);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("TOKEN_EXPIRED");
    expect(r.verdict.reasons).toContain("TOKEN_EXPIRED");
  });

  it("rejects a one-byte change to the payload", async () => {
    const tampered = structuredClone(fx.payload) as PlayIntegrityPayload & {
      requestDetails: { timestampMillis: string };
    };
    const ms = tampered.requestDetails.timestampMillis;
    tampered.requestDetails.timestampMillis = ms.endsWith("0") ? ms.slice(0, -1) + "1" : ms + "0";
    const r = await run(fx, tampered);
    expect(r.ok).toBe(false);
  });
});
