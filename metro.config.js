const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const defaultConfig = getDefaultConfig(__dirname);
// worker/ (Cloudflare Worker) no es parte de la app: que Metro no lo rastree.
const config = {
  resolver: {
    blockList: [
      defaultConfig.resolver.blockList,
      new RegExp(`^${path.join(__dirname, 'worker').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/.*`),
    ],
  },
};

module.exports = mergeConfig(defaultConfig, config);
