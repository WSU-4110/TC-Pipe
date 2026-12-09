// One config for every member's frontend tests (they live in several __tests__ / tests folders).
module.exports = {
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testMatch: ['<rootDir>/**/__tests__/**/*.test.{js,jsx}', '<rootDir>/tests/**/*.test.{js,jsx}'],
  testPathIgnorePatterns: ['/node_modules/', '/dist/'],
  moduleNameMapper: {
    '\\.(css|less|scss)$': '<rootDir>/pages/__tests__/styleMock.cjs',
  },
};
