import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { computeClientHash, encodeClientHashBase64 } from "@attest-toolkit/core";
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
  payloadDigest: string;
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

function digestPayload(p: PlayIntegrityPayload): string {
  return createHash("sha256").update(JSON.stringify(p)).digest("hex");
}

async function aligned(
  fx: AndroidDeviceFixture,
  p: PlayIntegrityPayload,
): Promise<PlayIntegrityPayload> {
  const out = structuredClone(p);
  const body = Buffer.from(fx.verify.bodyB64, "base64");
  const hash = await computeClientHash(fx.verify.method, fx.verify.path, fx.verify.nonce, body);
  out.requestDetails ??= { timestampMillis: "0" };
  out.requestDetails.requestHash = encodeClientHashBase64(hash);
  return out;
}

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

  it("payloadDigest matches sha256 of serialized payload", () => {
    expect(digestPayload(fx.payload)).toBe(fx.payloadDigest);
  });

  it("maps the recorded payload to the expected verdict", async () => {
    const at = Date.parse(fx.recordedAt);
    const r = await run(fx, await aligned(fx, fx.payload), at);
    expect(r.ok).toBe(fx.expected.ok);
    expect(r.verdict.trusted).toBe(fx.expected.trusted);
    expect(r.verdict.app).toBe(fx.expected.app);
    expect(r.verdict.device).toBe(fx.expected.device);
    expect(r.verdict.reasons).toEqual(fx.expected.reasons);
  });

  it("is TOKEN_EXPIRED 61 s after payload timestampMillis", async () => {
    const issuedAt = Number(fx.payload.requestDetails!.timestampMillis);
    const r = await run(fx, await aligned(fx, fx.payload), issuedAt + 61_000);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("TOKEN_EXPIRED");
    expect(r.verdict.reasons).toContain("TOKEN_EXPIRED");
  });

  it("rejects a payload with timestamp outside the freshness window", async () => {
    const at = Date.parse(fx.recordedAt);
    const stale = structuredClone(fx.payload);
    stale.requestDetails!.timestampMillis = String(at - 61_000);
    const r = await run(fx, await aligned(fx, stale), at);
    expect(r.ok).toBe(false);
    expect(r.verdict.reasons).toContain("TOKEN_EXPIRED");
  });
});
