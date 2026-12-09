import { createAttestFetch } from "./attestFetch";
import type { AttestFetchInit } from "./attestFetch";
import { AttestError, toAttestError } from "./errors";
import type { AttestErrorCode } from "./errors";
import { bodyToBase64 } from "./base64";
import { getAttestModule } from "./NativeAttest";
import type { AttestationMode } from "./NativeAttest";
import { validateBaseUrl } from "./url";

export type { AttestationMode, AttestErrorCode, AttestFetchInit };
export { AttestError, toAttestError, getAttestModule };

export interface AttestClientConfigure {
  baseUrl: string;
  mode: AttestationMode;
  androidCloudProjectNumber?: string;
}

export interface SignRequestParams {
  method: string;
  path: string;
  body: Uint8Array | string;
}

let baseUrl: string | undefined;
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
});

export const AttestClient = {
  async configure(opts: AttestClientConfigure): Promise<void> {
    validateConfigure(opts);
    await call(() => getAttestModule().configure(opts));
    baseUrl = opts.baseUrl;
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
