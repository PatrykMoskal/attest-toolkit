import { createAttestFetch } from "./attestFetch";
import type { AttestFetchInit } from "./attestFetch";
import { AttestError, toAttestError } from "./errors";
import type { AttestErrorCode } from "./errors";
import { bodyToBase64 } from "./base64";
import { getAttestModule } from "./NativeAttest";
import type { AttestationMode } from "./NativeAttest";
import { validateBaseUrl } from "./url";

export type { AttestationMode, AttestErrorCode, AttestFetchInit };
export { AttestError, toAttestError };

export interface AttestClientConfigure {
  baseUrl: string;
  mode: AttestationMode;
  androidCloudProjectNumber?: string;
  /** Per-attempt `attestFetch` timeout in ms. Default 30000; 0 disables it. JS only. */
  requestTimeoutMs?: number;
}

export interface SignRequestParams {
  method: string;
  path: string;
  body: Uint8Array | string;
}

let baseUrl: string | undefined;
const DEFAULT_TIMEOUT_MS = 30_000;
let requestTimeoutMs = DEFAULT_TIMEOUT_MS;
let inFlightAttest: Promise<void> | undefined;

async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw toAttestError(e);
  }
}

function validateConfigure(opts: AttestClientConfigure): void {
  const mode: unknown = opts.mode;
  if (mode !== "real" && mode !== "mock") {
    throw new AttestError("E_NOT_CONFIGURED", 'configure: mode must be "real" or "mock"');
  }
  validateBaseUrl(opts.baseUrl);
  const t = opts.requestTimeoutMs;
  if (
    t !== undefined &&
    !(typeof t === "number" && Number.isFinite(t) && t >= 0 && t <= 2147483647)
  ) {
    throw new AttestError(
      "E_NOT_CONFIGURED",
      "configure: requestTimeoutMs must be between 0 and 2147483647",
    );
  }
}

function signRequest(req: SignRequestParams): Promise<Record<string, string>> {
  return call(async () => {
    const result = await getAttestModule().signRequest({
      method: req.method,
      path: req.path,
      body: bodyToBase64(req.body),
    });
    return result as Record<string, string>;
  });
}

function attest(): Promise<void> {
  inFlightAttest ??= call(() => getAttestModule().attest()).finally(() => {
    inFlightAttest = undefined;
  });
  return inFlightAttest;
}

function resetKey(): Promise<void> {
  return call(() => getAttestModule().resetKey());
}

const attestFetchImpl = createAttestFetch({
  getBaseUrl() {
    if (baseUrl === undefined) {
      throw new AttestError("E_NOT_CONFIGURED", "attestFetch: call configure() first");
    }
    return baseUrl;
  },
  sign: signRequest,
  resetKey,
  attest,
  getTimeoutMs: () => requestTimeoutMs,
});

export const AttestClient = {
  async configure(opts: AttestClientConfigure): Promise<void> {
    validateConfigure(opts);
    const { requestTimeoutMs: timeoutMs, ...nativeOpts } = opts;
    await call(() => getAttestModule().configure(nativeOpts));
    baseUrl = opts.baseUrl;
    requestTimeoutMs = timeoutMs ?? DEFAULT_TIMEOUT_MS;
  },
  isSupported(): Promise<boolean> {
    return call(() => getAttestModule().isSupported());
  },
  attest,
  resetKey,
  signRequest,
  attestFetch(input: string | URL, init?: AttestFetchInit): Promise<Response> {
    return attestFetchImpl(input, init);
  },
};

export default AttestClient;
