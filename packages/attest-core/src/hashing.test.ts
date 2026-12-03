import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import { computeClientHashHex } from "./hashing.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const vectorsFile = join(root, "test-vectors/hashing.json");

type Vector = {
  id: string;
  method: string;
  path: string;
  nonce: string;
  body: string;
  bodyEncoding: "utf8" | "base64" | "hex";
  expectedSha256Hex: string;
};

function bodyToBytes(v: Vector): Uint8Array {
  if (v.bodyEncoding === "base64") {
    const bin = atob(v.body);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  if (v.bodyEncoding === "hex") {
    const out = new Uint8Array(v.body.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(v.body.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }
  return new TextEncoder().encode(v.body);
}

describe("computeClientHash", () => {
  const { vectors } = JSON.parse(readFileSync(vectorsFile, "utf8")) as {
    vectors: Vector[];
  };

  it("has at least 20 vectors", () => {
    expect(vectors.length).toBeGreaterThanOrEqual(20);
  });

  it.each(vectors.map((v) => [v.id, v] as const))(
    "vector %s",
    async (_id, v) => {
      const body = bodyToBytes(v);
      const hex = await computeClientHashHex(v.method, v.path, v.nonce, body);
      expect(hex).toBe(v.expectedSha256Hex);
    },
  );
});