export type AttestErrorCode =
  | "E_NOT_CONFIGURED"
  | "E_UNSUPPORTED"
  | "E_NONCE_TIMEOUT"
  | "E_TIMEOUT"
  | "E_ATTEST_REJECTED"
  | "E_KEY_INVALID"
  | "E_KEYCHAIN"
  | `E_NONCE_HTTP_${number}`
  | `E_INTEGRITY_${string}`;

const FIXED_CODES: ReadonlySet<string> = new Set([
  "E_NOT_CONFIGURED",
  "E_UNSUPPORTED",
  "E_NONCE_TIMEOUT",
  "E_TIMEOUT",
  "E_ATTEST_REJECTED",
  "E_KEY_INVALID",
  "E_KEYCHAIN",
]);

export function isAttestErrorCode(code: unknown): code is AttestErrorCode {
  if (typeof code !== "string") {
    return false;
  }
  return FIXED_CODES.has(code) || /^E_NONCE_HTTP_\d+$/.test(code) || /^E_INTEGRITY_.+$/.test(code);
}

// Error messages never contain a URL.
function scrubUrls(message: string): string {
  return message.replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, "[url]");
}

export class AttestError extends Error {
  readonly code: AttestErrorCode;

  constructor(code: AttestErrorCode, message?: string) {
    super(scrubUrls(message ?? code));
    this.name = "AttestError";
    this.code = code;
  }
}

/**
 * Maps a native rejection (an object with a `code`) to an AttestError. An AttestError passes
 * through. A rejection without a known code maps to `E_ATTEST_REJECTED` (fail closed).
 */
export function toAttestError(e: unknown): AttestError {
  if (e instanceof AttestError) {
    return e;
  }
  const obj =
    typeof e === "object" && e !== null ? (e as { code?: unknown; message?: unknown }) : {};
  const message = typeof obj.message === "string" ? obj.message : undefined;
  if (isAttestErrorCode(obj.code)) {
    return new AttestError(obj.code, message);
  }
  return new AttestError("E_ATTEST_REJECTED", message);
}
