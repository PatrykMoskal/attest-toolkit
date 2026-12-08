import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { encode } from "cbor2";

/**
 * Test-only stand-in for an iPhone's DCAppAttestService.generateAssertion.
 * Mirrors what node-app-attest's verifyAssertion checks.
 */
export function createFakeDevice(
  teamId: string,
  bundleId: string,
): {
  publicKeyPem: string;
  assert(clientDataHash: Uint8Array, counter: number): string;
} {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const publicKeyPem = publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
  const rpIdHash = createHash("sha256").update(`${teamId}.${bundleId}`).digest();

  return {
    publicKeyPem,
    assert(clientDataHash, counter) {
      const counterBytes = Buffer.alloc(4);
      counterBytes.writeUInt32BE(counter);
      const authenticatorData = Buffer.concat([
        rpIdHash,
        Buffer.from([0x00]),
        counterBytes,
      ]);
      const nonce = createHash("sha256")
        .update(Buffer.concat([authenticatorData, clientDataHash]))
        .digest();
      const signature = createSign("SHA256").update(nonce).sign(privateKey);
      return Buffer.from(
        encode({
          signature: new Uint8Array(signature),
          authenticatorData: new Uint8Array(authenticatorData),
        }),
      ).toString("base64");
    },
  };
}
