const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const defaultConfig = getDefaultConfig(__dirname);
// worker/ (Cloudflare Worker) y web/ (PWA) no son parte de la app nativa: que Metro no los rastree.
const config = {
  resolver: {
    blockList: [
      defaultConfig.resolver.blockList,
      ...['worker', 'web'].map(dir => new RegExp(`^${path.join(__dirname, dir).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/.*`)),
    ],
  },
};

module.exports = mergeConfig(defaultConfig, config);
