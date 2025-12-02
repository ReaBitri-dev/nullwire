const logger = require('../../../src/common/logger');

describe('logger utility', () => {
  const originalInfo = console.info;
  const originalWarn = console.warn;
  const originalError = console.error;
  let infoSpy;
  let warnSpy;
  let errorSpy;

  beforeEach(() => {
    infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    infoSpy.mockRestore();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
    console.info = originalInfo;
    console.warn = originalWarn;
    console.error = originalError;
  });

  test('info logs with timestamp prefix', () => {
    logger.info('test message');
    expect(infoSpy).toHaveBeenCalled();
    const call = infoSpy.mock.calls[0][0];
    expect(call).toContain('[INFO]');
    expect(call).toContain('test message');
  });

  test('warn and error log with appropriate levels', () => {
    logger.warn('warn message');
    logger.error('err message');
    expect(warnSpy).toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls[0][0]).toContain('[WARN]');
    expect(errorSpy.mock.calls[0][0]).toContain('[ERROR]');
  });
});
