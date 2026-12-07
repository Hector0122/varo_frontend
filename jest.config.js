module.exports = {
  preset: '@react-native/jest-preset',
  // worker/ es otro paquete (Cloudflare Worker) con sus propios tests en vitest.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/worker/'],
  modulePathIgnorePatterns: ['<rootDir>/worker/'],
};
