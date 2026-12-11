// Fake the "Attest" native module at the native boundary so @attest-toolkit/native's
// real JS (loadAttestModule) resolves under jest.
const {NativeModules} = require('react-native');

NativeModules.Attest = {
  configure: jest.fn(() => Promise.resolve()),
  isSupported: jest.fn(() => Promise.resolve(true)),
  attest: jest.fn(() => Promise.resolve()),
  resetKey: jest.fn(() => Promise.resolve()),
  signRequest: jest.fn(() =>
    Promise.resolve({
      'X-Attest-Platform': 'ios',
      'X-Attest-Nonce': 'mock-nonce',
      'X-Attest-Key-Id': 'mock-key',
      'X-Attest-Assertion': 'bW9jaw==',
    }),
  ),
  computeHashHexForTest: jest.fn(() => Promise.resolve('00'.repeat(32))),
};
