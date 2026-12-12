import {describe, expect, it, jest} from '@jest/globals';
import {createDemoRequests} from '../src/demoRequests';

const signed = {
  'X-Attest-Platform': 'android',
  'X-Attest-Nonce': 'n1',
  'X-Attest-Token': 'tok',
};

function setup(statuses: number[] = [403]) {
  const signRequest = jest.fn(async (_req: unknown) => signed);
  const calls: Array<{url: string; init?: RequestInit}> = [];
  const queue = [...statuses];
  const fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    calls.push({url: String(url), init});
    if (String(url).endsWith('/attest/challenge')) {
      return new Response(JSON.stringify({nonce: 'fresh'}), {status: 200});
    }
    const status = queue.shift() ?? 403;
    return new Response(JSON.stringify({error: 'x'}), {status});
  });
  const demo = createDemoRequests({
    signRequest,
    fetch: fetch as unknown as typeof globalThis.fetch,
    baseUrl: 'http://api',
  });
  return {demo, signRequest, calls};
}

describe('demoRequests', () => {
  it('tamper signs body A and sends body B', async () => {
    const {demo, signRequest, calls} = setup([403]);
    const res = await demo.tamper();
    expect(signRequest).toHaveBeenCalledTimes(1);
    const signedBody = (signRequest.mock.calls[0]![0] as {body: string}).body;
    const sent = calls[0]!;
    expect(sent.url).toBe('http://api/transfer');
    expect(sent.init?.method).toBe('POST');
    expect(sent.init?.body).not.toBe(signedBody);
    expect(sent.init?.headers).toMatchObject(signed);
    expect(res).toEqual({status: 403, body: '{"error":"x"}'});
  });

  it('replay sends the same signed headers and body twice and returns the second response', async () => {
    const {demo, signRequest, calls} = setup([200, 403]);
    const res = await demo.replay();
    expect(signRequest).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.init).toEqual(calls[0]!.init);
    expect(calls[0]!.init?.headers).toMatchObject(signed);
    expect(res.status).toBe(403);
  });

  it('unverified sends the unverified marker with a fresh nonce and no proof', async () => {
    const {demo, signRequest, calls} = setup([428]);
    const res = await demo.unverified();
    expect(signRequest).not.toHaveBeenCalled();
    expect(calls[0]!.url).toBe('http://api/attest/challenge');
    expect(calls[1]!.url).toBe('http://api/transfer');
    expect(calls[1]!.init?.headers).toEqual({
      'Content-Type': 'application/json',
      'X-Attest-Platform': 'unverified',
      'X-Attest-Nonce': 'fresh',
    });
    expect(res.status).toBe(428);
  });
});
