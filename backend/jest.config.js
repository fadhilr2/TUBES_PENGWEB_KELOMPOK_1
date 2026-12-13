module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/test/fadiil'],
  testMatch: ['**/*.spec.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/test/fadiil/tsconfig.json' }],
  },
};
