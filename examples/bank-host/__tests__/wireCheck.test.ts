import {describe, expect, it} from '@jest/globals';
import {runWireCheck, type WireFetch} from '../src/wireCheck';

type Echo = {path: string; bytes: Uint8Array};

/** A fake attestFetch whose "server" echoes what it received, after `tweak`. */
function fakeFetch(tweak: (echo: Echo) => Echo | number = e => e): WireFetch {
  return async (input, init) => {
    const url = new URL(input);
    const bytes =
      typeof init.body === 'string'
        ? new TextEncoder().encode(init.body)
        : init.body;
    const out = tweak({path: url.pathname + url.search, bytes});
    if (typeof out === 'number') {
      return new Response('{}', {status: out});
    }
    return new Response(
      JSON.stringify({
        path: out.path,
        bodyB64: Buffer.from(out.bytes).toString('base64'),
      }),
      {status: 200},
    );
  };
}

describe('runWireCheck', () => {
  it('passes when the server receives the exact path and bytes', async () => {
    await expect(
      runWireCheck({attestFetch: fakeFetch(), baseUrl: 'http://api'}),
    ).resolves.toEqual({ok: true, failures: []});
  });

  it('percent-encodes a non-ASCII baseUrl path prefix', async () => {
    const result = await runWireCheck({
      attestFetch: fakeFetch(),
      baseUrl: 'http://api/café',
    });
    expect(result).toEqual({ok: true, failures: []});
  });

  it('keeps a baseUrl path prefix in the expected path', async () => {
    const seen: string[] = [];
    const result = await runWireCheck({
      attestFetch: fakeFetch(e => {
        seen.push(e.path);
        return e;
      }),
      baseUrl: 'http://api/v1',
    });
    expect(result).toEqual({ok: true, failures: []});
    expect(seen).toEqual([
      '/v1/debug/wire/caf%C3%A9%20x?to=a%2Fb&n=1',
      '/v1/debug/wire/text',
    ]);
  });

  it('names the case when one byte differs', async () => {
    const result = await runWireCheck({
      attestFetch: fakeFetch(e =>
        e.bytes[e.bytes.length - 1] === 0xff
          ? {...e, bytes: Uint8Array.from([...e.bytes.slice(0, -1), 0xfe])}
          : e,
      ),
      baseUrl: 'http://api',
    });
    expect(result).toEqual({ok: false, failures: ['binary: body']});
  });

  it('names the case when the path is re-encoded', async () => {
    const result = await runWireCheck({
      attestFetch: fakeFetch(e =>
        e.path.includes('caf')
          ? {...e, path: '/debug/wire/café%20x?to=a%2Fb&n=1'}
          : e,
      ),
      baseUrl: 'http://api',
    });
    expect(result).toEqual({ok: false, failures: ['binary: path']});
  });

  it('reports an invalid baseUrl without throwing', async () => {
    const result = await runWireCheck({
      attestFetch: fakeFetch(),
      baseUrl: 'not-a-valid-url',
    });
    expect(result.ok).toBe(false);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toMatch(/^baseUrl:/);
  });

  it('reports a non-200 and a thrown fetch without throwing', async () => {
    const http = await runWireCheck({
      attestFetch: fakeFetch(e => (e.path.endsWith('/text') ? 403 : e)),
      baseUrl: 'http://api',
    });
    expect(http).toEqual({ok: false, failures: ['text: HTTP 403']});

    const thrown = await runWireCheck({
      attestFetch: async () => {
        throw new Error('offline');
      },
      baseUrl: 'http://api',
    });
    expect(thrown).toEqual({
      ok: false,
      failures: ['binary: offline', 'text: offline'],
    });
  });
});
