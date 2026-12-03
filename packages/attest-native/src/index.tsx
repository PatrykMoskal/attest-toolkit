import type { AttestationMode } from "./NativeAttest";
import AttestModule from "./NativeAttest";

export type { AttestationMode };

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

function bodyToBase64(body: Uint8Array | string): string {
  const bytes =
    typeof body === "string"
      ? new TextEncoder().encode(body)
      : body;
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

export const AttestClient = {
  configure(opts: AttestClientConfigure): Promise<void> {
    return AttestModule.configure(opts);
  },
  isSupported(): Promise<boolean> {
    return AttestModule.isSupported();
  },
  attest(): Promise<void> {
    return AttestModule.attest();
  },
  async signRequest(req: SignRequestParams): Promise<Record<string, string>> {
    const result = await AttestModule.signRequest({
      method: req.method,
      path: req.path,
      body: bodyToBase64(req.body),
    });
    return result as Record<string, string>;
  },
  computeHashHex(
    method: string,
    path: string,
    nonce: string,
    body: Uint8Array | string,
  ): Promise<string> {
    return AttestModule.computeHashHex(
      method,
      path,
      nonce,
      bodyToBase64(body),
    );
  },
};

export default AttestClient;