const net = require('net');
const { startServer } = require('../../../src/server/index');

describe('server startServer', () => {
  test('starts listening on provided host/port', async () => {
    const server = startServer({ host: '127.0.0.1', port: 0 });
    await new Promise((resolve) => server.once('listening', resolve));
    const address = server.address();
    expect(address.port).toBeGreaterThan(0);

    await new Promise((resolve) => {
      const socket = net.connect(address.port, address.address, () => {
        socket.destroy();
        resolve();
      });
    });
    await new Promise((resolve) => server.close(resolve));
  });
});
