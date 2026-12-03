import {
  computeClientHashHex,
  encodeClientHashBase64,
} from "attest-core";
import { describe, expect, it } from "vitest";
import { verifyAndroidToken } from "./verifier.js";

describe("verifyAndroidToken", () => {
  it("reports HASH_MISMATCH when request hash differs", async () => {
    const body = new TextEncoder().encode("{}");
    const hashHex = await computeClientHashHex(
      "POST",
      "/transfer",
      "n1",
      body,
    );
    const correctB64 = encodeClientHashBase64(
      Uint8Array.from(Buffer.from(hashHex, "hex")),
    );

    const hooks = {
      decodeToken: async () => ({
        requestDetails: { requestHash: "wrong" },
        appIntegrity: {
          appRecognitionVerdict: "PLAY_RECOGNIZED",
          packageName: "com.example.bank",
        },
        deviceIntegrity: {
          deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"],
        },
      }),
    };

    const wrong = await verifyAndroidToken(
      hooks,
      { packageName: "com.example.bank", cloudProjectNumber: "1" },
      {
        token: "t",
        method: "POST",
        path: "/transfer",
        nonce: "n1",
        bodyBytes: body,
      },
    );
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) {
      expect(wrong.reason).toBe("HASH_MISMATCH");
    }

    const hooksOk = {
      decodeToken: async () => ({
        requestDetails: { requestHash: correctB64 },
        appIntegrity: {
          appRecognitionVerdict: "PLAY_RECOGNIZED",
          packageName: "com.example.bank",
        },
        deviceIntegrity: {
          deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"],
        },
      }),
    };

    const ok = await verifyAndroidToken(
      hooksOk,
      { packageName: "com.example.bank", cloudProjectNumber: "1" },
      {
        token: "t",
        method: "POST",
        path: "/transfer",
        nonce: "n1",
        bodyBytes: body,
      },
    );
    expect(ok.ok).toBe(true);
  });
});