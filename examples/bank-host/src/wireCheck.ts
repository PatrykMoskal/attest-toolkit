import {parseHttpUrl} from '../../../packages/attest-native/src/url';

export type WireFetch = (
  input: string,
  init: {
    method: 'POST';
    headers?: Record<string, string>;
    body: string | Uint8Array;
  },
) => Promise<Response>;

export type WireCheckResult = {ok: boolean; failures: string[]};

type WireCase = {
  name: string;
  /** Appended to baseUrl as the caller would write it. */
  input: string;
  /** What the server must see as req.originalUrl (K8 percent-encoding), without the baseUrl prefix. */
  expectedPath: string;
  body: string | Uint8Array;
  headers?: Record<string, string>;
};

// Bytes that UTF-8 or base64 mishandling would change: NUL, 0x7F, a lone continuation byte, é, 0xFF.
const CASES: WireCase[] = [
  {
    name: 'binary',
    input: '/debug/wire/café x?to=a%2Fb&n=1',
    expectedPath: '/debug/wire/caf%C3%A9%20x?to=a%2Fb&n=1',
    body: new Uint8Array([0x00, 0x7f, 0x80, 0xc3, 0xa9, 0xff]),
  },
  {
    name: 'text',
    input: '/debug/wire/text',
    expectedPath: '/debug/wire/text',
    body: '{"note":"zażółć ✓"}',
    headers: {'Content-Type': 'application/json'},
  },
];

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

/**
 * D2: sends each case through attestFetch to the development echo route and compares
 * what the server received with what was meant to be sent. Never throws.
 */
export async function runWireCheck(deps: {
  attestFetch: WireFetch;
  baseUrl: string;
}): Promise<WireCheckResult> {
  let prefix = '';
  try {
    const basePath = parseHttpUrl(deps.baseUrl).path;
    prefix = basePath === '/' ? '' : basePath;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {ok: false, failures: [`baseUrl: ${message}`]};
  }
  const failures: string[] = [];
  for (const c of CASES) {
    try {
      const res = await deps.attestFetch(`${deps.baseUrl}${c.input}`, {
        method: 'POST',
        ...(c.headers ? {headers: c.headers} : {}),
        body: c.body,
      });
      if (res.status !== 200) {
        failures.push(`${c.name}: HTTP ${res.status}`);
        continue;
      }
      const echo = (await res.json()) as {path?: unknown; bodyB64?: unknown};
      const bytes =
        typeof c.body === 'string' ? new TextEncoder().encode(c.body) : c.body;
      if (echo.path !== `${prefix}${c.expectedPath}`) {
        failures.push(`${c.name}: path`);
      }
      if (echo.bodyB64 !== base64(bytes)) {
        failures.push(`${c.name}: body`);
      }
    } catch (e) {
      failures.push(`${c.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return {ok: failures.length === 0, failures};
}
