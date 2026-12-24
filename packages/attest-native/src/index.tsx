import { createAttestFetch } from "./attestFetch";
import type { AttestFetchInit } from "./attestFetch";
import { AttestError, toAttestError } from "./errors";
import type { AttestErrorCode } from "./errors";
import { bodyToBase64 } from "./base64";
import { MOCK_VERDICTS, mockVerdictHeader } from "./mockVerdict";
import type { AttestMockVerdict } from "./mockVerdict";
import { getAttestModule } from "./NativeAttest";
import type { AttestationMode } from "./NativeAttest";
import { validateBaseUrl } from "./url";

export type { AttestationMode, AttestErrorCode, AttestFetchInit, AttestMockVerdict };
export { AttestError, toAttestError };

export interface AttestClientConfigure {
  baseUrl: string;
  mode: AttestationMode;
  androidCloudProjectNumber?: string;
  /** Per-attempt `attestFetch` timeout in ms. Default 30000; 0 disables it. JS only. */
  requestTimeoutMs?: number;
  /** Mock mode only: the verdict sent to the mock server. Default `trusted`. JS only. */
  mockVerdict?: AttestMockVerdict;
}

export interface SignRequestParams {
  method: string;
  path: string;
  body: Uint8Array | string;
}

let baseUrl: string | undefined;
const DEFAULT_TIMEOUT_MS = 30_000;
let requestTimeoutMs = DEFAULT_TIMEOUT_MS;
let mockVerdict: AttestMockVerdict | undefined;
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
  if (opts.mockVerdict !== undefined) {
    if (mode !== "mock") {
      throw new AttestError("E_NOT_CONFIGURED", 'configure: mockVerdict needs mode "mock"');
    }
    if (!MOCK_VERDICTS.includes(opts.mockVerdict)) {
      throw new AttestError("E_NOT_CONFIGURED", "configure: unknown mockVerdict");
    }
  }
}

function signRequest(req: SignRequestParams): Promise<Record<string, string>> {
  return call(async () => {
    const result = await getAttestModule().signRequest({
      method: req.method,
      path: req.path,
      body: bodyToBase64(req.body),
    });
    const headers = result as Record<string, string>;
    // Native sends this header only in mock mode, which it allows only in debug builds.
    if (mockVerdict === undefined || headers["X-Attest-Mock-Verdict"] === undefined) {
      return headers;
    }
    const platform = headers["X-Attest-Platform"] === "android" ? "android" : "ios";
    return { ...headers, "X-Attest-Mock-Verdict": mockVerdictHeader(mockVerdict, platform) };
  });
}

function attest(): Promise<void> {
  inFlightAttest ??= call(() => getAttestModule().attest()).finally(() => {
    inFlightAttest = undefined;
  });
  return inFlightAttest;
}

async function resetKey(): Promise<void> {
  // A running attest() may already have seen the old key; the next one must not join it.
  await inFlightAttest?.catch(() => undefined);
  await call(() => getAttestModule().resetKey());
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
    const { requestTimeoutMs: timeoutMs, mockVerdict: verdict, ...nativeOpts } = opts;
    await call(() => getAttestModule().configure(nativeOpts));
    baseUrl = opts.baseUrl;
    requestTimeoutMs = timeoutMs ?? DEFAULT_TIMEOUT_MS;
    mockVerdict = verdict;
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
