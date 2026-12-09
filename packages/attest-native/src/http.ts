import AttestModule from "./NativeAttest";
import type { SignRequestParams } from "./index";

export async function signRequestWithRecovery(
  sign: (req: SignRequestParams) => Promise<Record<string, string>>,
  req: SignRequestParams,
  fetchImpl: typeof fetch,
  baseUrl: string,
): Promise<Record<string, string>> {
  const headers = await sign(req);
  const probe = await fetchImpl(`${baseUrl}/attest/health-key-unknown`, {
    method: "HEAD",
    headers,
  }).catch(() => null);
  if (probe?.status === 401) {
    const body = (await probe.json().catch(() => ({}))) as { reason?: string } | null;
    if (body?.reason === "KEY_UNKNOWN") {
      await AttestModule.attest();
      return sign(req);
    }
  }
  return headers;
}
