import {expect, it} from '@jest/globals';
import {resolveApiUrl} from '../src/apiUrl';

const MISSING = /^BANK_API_URL is missing\./;

it('uses the env URL in real mode', () => {
  expect(resolveApiUrl('real', 'http://192.168.1.5:3001', 'android')).toBe(
    'http://192.168.1.5:3001',
  );
});

it('trims white space around the env URL', () => {
  expect(resolveApiUrl('real', '  http://192.168.1.5:3001 \n', 'android')).toBe(
    'http://192.168.1.5:3001',
  );
});

it.each([undefined, '', '   '])(
  'throws in real mode when the URL is %p',
  (url: string | undefined) => {
    expect(() => resolveApiUrl('real', url, 'android')).toThrow(MISSING);
  },
);

it('defaults to 10.0.2.2 on Android in mock mode', () => {
  expect(resolveApiUrl('mock', undefined, 'android')).toBe(
    'http://10.0.2.2:3001',
  );
});

it('defaults to localhost on iOS in mock mode', () => {
  expect(resolveApiUrl('mock', '  ', 'ios')).toBe('http://localhost:3001');
});

it('prefers the env URL in mock mode too', () => {
  expect(resolveApiUrl('mock', 'http://10.0.0.9:3001', 'android')).toBe(
    'http://10.0.0.9:3001',
  );
});
