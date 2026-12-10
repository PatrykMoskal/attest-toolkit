const NL = 0x0a;

function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

export function concatClientHashPayload(
  method: string,
  path: string,
  nonce: string,
  bodyBytes: Uint8Array,
): Uint8Array {
  const m = utf8(method.toUpperCase());
  const p = utf8(path);
  const n = utf8(nonce);
  const total = m.length + 1 + p.length + 1 + n.length + 1 + bodyBytes.length;
  const buf = new Uint8Array(total);
  let off = 0;
  const append = (part: Uint8Array, withNl: boolean) => {
    buf.set(part, off);
    off += part.length;
    if (withNl) {
      buf[off++] = NL;
    }
  };
  append(m, true);
  append(p, true);
  append(n, true);
  buf.set(bodyBytes, off);
  return buf;
}

export async function computeClientHash(
  method: string,
  path: string,
  nonce: string,
  bodyBytes: Uint8Array,
): Promise<Uint8Array> {
  const payload = concatClientHashPayload(method, path, nonce, bodyBytes);
  const copy = new Uint8Array(payload.length);
  copy.set(payload);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return new Uint8Array(digest);
}

export async function computeClientHashHex(
  method: string,
  path: string,
  nonce: string,
  bodyBytes: Uint8Array,
): Promise<string> {
  const hash = await computeClientHash(method, path, nonce, bodyBytes);
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function encodeClientHashBase64(hash: Uint8Array): string {
  let binary = "";
  for (const byte of hash) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}
