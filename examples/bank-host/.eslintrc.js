module.exports = {
  root: true,
  extends: '@react-native',
  overrides: [
    {
      // Jest injects `jest`, `describe`, `it`, `expect` etc. as globals.
      files: ['__tests__/**/*', 'jest.setup.js', '**/*.test.{js,jsx,ts,tsx}'],
      env: {jest: true},
    },
  ],
};
