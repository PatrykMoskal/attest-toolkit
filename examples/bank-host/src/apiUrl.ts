/** Picks the bank-server base URL. Kept free of `@env` so it can be tested directly. */
export function resolveApiUrl(
  mode: 'mock' | 'real',
  envUrl: string | undefined,
  os: string,
): string {
  const fromEnv = envUrl?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  if (mode === 'mock') {
    return os === 'android' ? 'http://10.0.2.2:3001' : 'http://localhost:3001';
  }
  throw new Error(
    'BANK_API_URL is missing. Set http://<your-LAN-IP>:3001 in examples/bank-host/.env and restart Metro with --reset-cache.',
  );
}
