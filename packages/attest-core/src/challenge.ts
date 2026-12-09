export function generateNonce(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function challengeExpiresAt(ttlSec: number, now = Date.now()): string {
  return new Date(now + ttlSec * 1000).toISOString();
}
