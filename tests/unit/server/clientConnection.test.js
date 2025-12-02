const EventEmitter = require('events');
const ClientConnection = require('../../../src/server/clientConnection');
const { encodeMessage } = require('../../../src/common/framing');

class MockSocket extends EventEmitter {
  constructor() {
    super();
    this.written = [];
    this.destroyed = false;
  }

  write(buf) {
    this.written.push(buf);
    return true;
  }

  destroy() {
    this.destroyed = true;
    this.emit('close');
  }
}

describe('ClientConnection', () => {
  test('invokes onMessage handler for framed input', (done) => {
    const socket = new MockSocket();
    const conn = new ClientConnection(socket);
    conn.onMessage = (msg) => {
      expect(msg).toEqual({ hello: 'world' });
      done();
    };
    socket.emit('data', encodeMessage({ hello: 'world' }));
  });

  test('send writes framed payload', (done) => {
    const socket = new MockSocket();
    socket.write = jest.fn(socket.write.bind(socket));
    const conn = new ClientConnection(socket);
    conn.send({ ping: true });
    setImmediate(() => {
      expect(socket.written.length).toBe(1);
      expect(Buffer.isBuffer(socket.written[0])).toBe(true);
      socket.destroy();
      done();
    });
  });
});
