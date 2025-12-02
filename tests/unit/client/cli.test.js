const { execFile } = require('child_process');
const path = require('path');

describe('CLI entrypoint', () => {
  const cliPath = path.join(__dirname, '../../../src/client/cli.js');

  test('prints usage on missing args', (done) => {
    execFile('node', [cliPath], (err, stdout, stderr) => {
      expect(err).not.toBeNull();
      expect(stdout).toContain('Usage: nullwire <host|join <sessionCode>>');
      done();
    });
  });
});
