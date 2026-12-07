module.exports = {
  preset: '@react-native/jest-preset',
  // worker/ (Cloudflare Worker) y web/ (PWA) son otros paquetes con sus propios tests en vitest.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/worker/', '<rootDir>/web/'],
  modulePathIgnorePatterns: ['<rootDir>/worker/', '<rootDir>/web/'],
};
