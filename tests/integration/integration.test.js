const net = require('net');
const { startServer } = require('../../src/server/index');
const { encodeMessage, createMessageStream } = require('../../src/common/framing');
const { MESSAGE_TYPES } = require('../../src/server/protocol');

jest.setTimeout(10000);

// Helper to create a client connection and capture framed messages.
function connectClient(port) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('error', reject);
    socket.once('connect', () => {
      const messages = [];
      createMessageStream(socket, (msg) => messages.push(msg));
      const send = (obj) => socket.write(encodeMessage(obj));
      resolve({ socket, messages, send });
    });
  });
}

// Wait for a specific message type to arrive or time out.
function waitForMessage(messages, type, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const interval = setInterval(() => {
      const msg = messages.find((m) => m.type === type);
      if (msg) {
        clearInterval(interval);
        resolve(msg);
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(interval);
        reject(new Error(`Timed out waiting for ${type}`));
      }
    }, 25);
  });
}

describe('Nullwire relay integration', () => {
  let server;
  let port;

  beforeAll(async () => {
    server = startServer({ host: '127.0.0.1', port: 0 });
    await new Promise((resolve) => server.once('listening', resolve));
    port = server.address().port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test('forwards chat messages between two clients in a session', async () => {
    const host = await connectClient(port);
    const joiner = await connectClient(port);
    const waitForClose = (conn) => new Promise((resolve) => conn.socket.once('close', resolve));

    host.send({ type: MESSAGE_TYPES.CREATE_SESSION_REQUEST });
    const createResp = await waitForMessage(host.messages, MESSAGE_TYPES.CREATE_SESSION_RESPONSE);

    joiner.send({
      type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
      sessionCode: createResp.sessionCode,
    });

    const joinResult = await waitForMessage(joiner.messages, MESSAGE_TYPES.JOIN_SESSION_RESULT);
    expect(joinResult.success).toBe(true);
    expect(joinResult.sessionId).toBe(createResp.sessionId);

    await waitForMessage(host.messages, MESSAGE_TYPES.PEER_JOINED_NOTIFICATION);

    const sampleCipher = 'cipher-text';
    const sampleNonce = 'nonce123';
    host.send({
      type: MESSAGE_TYPES.CHAT_MESSAGE,
      sessionId: createResp.sessionId,
      nonce: sampleNonce,
      ciphertext: sampleCipher,
    });

    const forwarded = await waitForMessage(joiner.messages, MESSAGE_TYPES.CHAT_MESSAGE_FORWARD);
    expect(forwarded.ciphertext).toBe(sampleCipher);
    expect(forwarded.nonce).toBe(sampleNonce);

    host.socket.destroy();
    joiner.socket.destroy();

    await Promise.all([waitForClose(host), waitForClose(joiner)]);
  });
});
