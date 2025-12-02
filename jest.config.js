/**
 * Jest configuration for Nullwire.
 * Separates unit and integration tests for clarity.
 */
module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.(test|spec).js'],
  testPathIgnorePatterns: ['/node_modules/'],
};
