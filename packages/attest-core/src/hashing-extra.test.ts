import { describe, expect, it } from "vitest";
import {
  concatClientHashPayload,
  encodeClientHashBase64,
  computeClientHash,
} from "./hashing.js";

describe("hashing helpers", () => {
  it("concatenates with newline separators", () => {
    const payload = concatClientHashPayload("post", "/x", "n", new Uint8Array());
    expect(payload[payload.length - 1]).toBe(0x0a);
  });

  it("encodes base64", async () => {
    const hash = await computeClientHash("GET", "/", "n", new Uint8Array());
    const b64 = encodeClientHashBase64(hash);
    expect(b64.length).toBeGreaterThan(10);
  });
});