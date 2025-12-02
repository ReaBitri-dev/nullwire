const { fingerprintFromKey } = require('../../../src/common/fingerprint');

describe('fingerprint helper', () => {
  test('produces deterministic fingerprint for the same key', () => {
    const key = Buffer.alloc(32, 7);
    const fp1 = fingerprintFromKey(key);
    const fp2 = fingerprintFromKey(key);
    expect(fp1).toBe(fp2);
    expect(fp1.split('-').length).toBeGreaterThanOrEqual(3);
  });
});
