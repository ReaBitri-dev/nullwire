const EventEmitter = require('events');
const { encodeMessage } = require('../../../src/common/framing');

// Mock net.connect to return a controllable socket.
const mockConnect = jest.fn();
jest.mock('net', () => ({
  connect: (...args) => mockConnect(...args),
}));

// Import after mocking net.
const clientApp = require('../../../src/client/clientApp');

class MockSocket extends EventEmitter {
  constructor() {
    super();
    this.writes = [];
  }

  write(chunk) {
    this.writes.push(chunk);
  }

  end() {
    this.emit('close');
  }

  destroy() {
    this.emit('close');
  }
}

describe('clientApp', () => {
  beforeEach(() => {
    mockConnect.mockImplementation((port, host, cb) => {
      const sock = new MockSocket();
      if (cb) setImmediate(cb);
      return sock;
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('startHost sends create session request', async () => {
    const socket = new MockSocket();
    mockConnect.mockImplementation((port, host, cb) => {
      if (cb) setImmediate(cb);
      return socket;
    });

    await clientApp.startHost();

    expect(socket.writes.length).toBeGreaterThan(0);
    const firstFrame = socket.writes[0];
    const body = JSON.parse(firstFrame.slice(4).toString());
    expect(body.type).toBe('CREATE_SESSION_REQUEST');
    socket.destroy();
  });

  test('startJoin sends join session request', async () => {
    const socket = new MockSocket();
    mockConnect.mockImplementation((port, host, cb) => {
      if (cb) setImmediate(cb);
      return socket;
    });

    await clientApp.startJoin('TEST');

    expect(socket.writes.length).toBeGreaterThan(0);
    const payload = socket.writes[0];
    expect(Buffer.isBuffer(payload)).toBe(true);
    const body = JSON.parse(payload.slice(4).toString());
    expect(body.type).toBe('JOIN_SESSION_REQUEST');
    expect(body.sessionCode).toBe('TEST');
    // Simulate server join result to ensure handler does not throw.
    const joinResp = encodeMessage({
      type: 'JOIN_SESSION_RESULT',
      success: false,
      reason: 'Session not found',
    });
    socket.emit('data', joinResp);
    socket.destroy();
  });
});
