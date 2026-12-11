export type DemoResult = {status: number; body: string};

type Signer = (req: {
  method: string;
  path: string;
  body: string;
}) => Promise<Record<string, string>>;

export type DemoDeps = {
  signRequest: Signer;
  fetch: typeof fetch;
  baseUrl: string;
};

const SIGNED_BODY = JSON.stringify({amount: 10});
const TAMPERED_BODY = JSON.stringify({amount: 99999});
const JSON_HEADERS = {'Content-Type': 'application/json'};

/** Dev-only requests that exercise the deny and step-up paths of the server policy. */
export function createDemoRequests({signRequest, fetch, baseUrl}: DemoDeps) {
  const post = async (
    headers: Record<string, string>,
    body: string,
  ): Promise<DemoResult> => {
    const res = await fetch(`${baseUrl}/transfer`, {
      method: 'POST',
      headers,
      body,
    });
    return {status: res.status, body: await res.text()};
  };
  const sign = () =>
    signRequest({method: 'POST', path: '/transfer', body: SIGNED_BODY});

  return {
    /** Signs one body and sends another: 403 HASH_MISMATCH (Android) or SIGNATURE_INVALID (iOS). */
    async tamper(): Promise<DemoResult> {
      const headers = await sign();
      return post({...JSON_HEADERS, ...headers}, TAMPERED_BODY);
    },
    /** Sends one signed request twice: the second answers 403 NONCE_REUSED. */
    async replay(): Promise<DemoResult> {
      const headers = {...JSON_HEADERS, ...(await sign())};
      await post(headers, SIGNED_BODY);
      return post(headers, SIGNED_BODY);
    },
    /** Sends the unverified marker with a fresh nonce: the R3 policy answers 428 step-up. */
    async unverified(): Promise<DemoResult> {
      const res = await fetch(`${baseUrl}/attest/challenge`);
      const {nonce} = (await res.json()) as {nonce: string};
      return post(
        {
          ...JSON_HEADERS,
          'X-Attest-Platform': 'unverified',
          'X-Attest-Nonce': nonce,
        },
        SIGNED_BODY,
      );
    },
  };
}
