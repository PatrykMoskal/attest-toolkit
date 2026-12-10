/** Bridge encoding: base64 of the exact bytes (a string is encoded as UTF-8 first). */
export function bodyToBase64(body: Uint8Array | string): string {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}
