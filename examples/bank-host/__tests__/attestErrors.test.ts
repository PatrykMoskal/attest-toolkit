import {describe, expect, it} from '@jest/globals';
import {describeAttestError} from '../src/attestErrors';

describe('describeAttestError', () => {
  it.each([
    ['E_NOT_CONFIGURED', 'fix-config'],
    ['E_UNSUPPORTED', 'send-unverified'],
    ['E_NONCE_TIMEOUT', 'retry'],
    ['E_TIMEOUT', 'retry'],
    ['E_ATTEST_REJECTED', 'stop'],
    ['E_KEY_INVALID', 'stop'],
    ['E_KEYCHAIN', 'stop'],
    ['E_NONCE_HTTP_503', 'retry'],
    ['E_NONCE_HTTP_0', 'retry'],
    ['E_NONCE_HTTP_404', 'stop'],
    ['E_INTEGRITY_-19', 'retry'],
    ['E_SOMETHING_NEW', 'stop'],
  ])('%s -> %s', (code, action) => {
    expect(describeAttestError(code).action).toBe(action);
  });

  it.each([
    'E_NOT_CONFIGURED',
    'E_UNSUPPORTED',
    'E_NONCE_TIMEOUT',
    'E_TIMEOUT',
    'E_ATTEST_REJECTED',
    'E_KEY_INVALID',
    'E_KEYCHAIN',
    'E_NONCE_HTTP_503',
    'E_INTEGRITY_-19',
    'E_SOMETHING_NEW',
  ])('%s has a message without a URL', code => {
    const {message} = describeAttestError(code);
    expect(message).not.toBe('');
    expect(message).not.toMatch(/https?:|:\/\//);
  });
});
