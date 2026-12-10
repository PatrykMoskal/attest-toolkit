export type ErrorAction =
  'retry' | 'reset-key-and-retry' | 'send-unverified' | 'fix-config' | 'stop';

export function describeAttestError(code: string): {
  action: ErrorAction;
  message: string;
} {
  switch (code) {
    case 'E_NOT_CONFIGURED':
      return {
        action: 'fix-config',
        message: 'Call configure() with a valid base URL and mode first.',
      };
    case 'E_UNSUPPORTED':
      return {
        action: 'send-unverified',
        message:
          'This device cannot attest. Send the request unverified, or block it.',
      };
    case 'E_NONCE_TIMEOUT':
      return {
        action: 'retry',
        message: 'The challenge request timed out. Try again.',
      };
    case 'E_ATTEST_REJECTED':
      return {
        action: 'stop',
        message:
          'The platform rejected the attestation. Do not send the request.',
      };
    case 'E_KEY_INVALID':
      return {
        action: 'reset-key-and-retry',
        message:
          'The device key is no longer valid. Reset it and attest again.',
      };
    case 'E_KEYCHAIN':
      return {
        action: 'stop',
        message: 'The key store failed. Do not send the request.',
      };
  }
  const http = /^E_NONCE_HTTP_(\d+)$/.exec(code);
  if (http) {
    const n = Number(http[1]);
    return n === 0 || n >= 500
      ? {
          action: 'retry',
          message: `The challenge endpoint failed (${n}). Try again.`,
        }
      : {
          action: 'stop',
          message: `The challenge endpoint refused the request (${n}). Check the server.`,
        };
  }
  if (/^E_INTEGRITY_.+$/.test(code)) {
    return {action: 'retry', message: 'The integrity check failed. Try again.'};
  }
  return {
    action: 'stop',
    message: 'Unknown attest error. Do not send the request.',
  };
}
