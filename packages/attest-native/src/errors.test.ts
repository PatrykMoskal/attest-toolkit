import { describe, expect, it } from "vitest";
import { AttestError, toAttestError } from "./errors";

describe("toAttestError", () => {
  it.each([
    "E_NOT_CONFIGURED",
    "E_UNSUPPORTED",
    "E_NONCE_TIMEOUT",
    "E_TIMEOUT",
    "E_ATTEST_REJECTED",
    "E_KEY_INVALID",
    "E_KEYCHAIN",
    "E_NONCE_HTTP_503",
    "E_INTEGRITY_-19",
  ])("keeps the native code %s", (code) => {
    const err = toAttestError({ code, message: "boom" });
    expect(err).toBeInstanceOf(AttestError);
    expect(err.code).toBe(code);
    expect(err.message).toBe("boom");
  });

  it("passes an AttestError through", () => {
    const e = new AttestError("E_KEYCHAIN");
    expect(toAttestError(e)).toBe(e);
  });

  it("maps an unknown rejection to E_ATTEST_REJECTED", () => {
    expect(toAttestError(new Error("x")).code).toBe("E_ATTEST_REJECTED");
    expect(toAttestError({ code: "E_WHAT" }).code).toBe("E_ATTEST_REJECTED");
    expect(toAttestError("str").code).toBe("E_ATTEST_REJECTED");
  });

  it("never keeps a URL in the message", () => {
    const err = toAttestError({
      code: "E_NONCE_HTTP_500",
      message: "GET https://api.example.com/v1/x?y=1 failed",
    });
    expect(err.message).not.toContain("api.example.com");
    expect(err.message).not.toContain("https://");
  });
});
