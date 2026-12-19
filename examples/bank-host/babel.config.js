const path = require('path');

module.exports = function (api) {
  // react-native-dotenv inlines .env at transform time; caching stale @env breaks LAN URL changes.
  api.cache(false);
  return {
    presets: ['module:@react-native/babel-preset'],
    plugins: [
      [
        'module:react-native-dotenv',
        {
          moduleName: '@env',
          path: path.resolve(__dirname, '.env'),
          allowUndefined: true,
        },
      ],
    ],
  };
};
