// Fake the "Attest" native module at the native boundary so attest-native's
// real JS (loadAttestModule) resolves under jest.
const {NativeModules} = require('react-native');

NativeModules.Attest = {
  configure: jest.fn(() => Promise.resolve()),
  isSupported: jest.fn(() => Promise.resolve(true)),
  attest: jest.fn(() => Promise.resolve()),
  signRequest: jest.fn(() =>
    Promise.resolve({
      'X-Attest-Signature': 'mock-signature',
      'X-Attest-Nonce': 'mock-nonce',
    }),
  ),
  computeHashHex: jest.fn(() => Promise.resolve('00'.repeat(32))),
};
