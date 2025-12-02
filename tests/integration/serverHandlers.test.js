const net = require('net');
const { startServer } = require('../../src/server/index');
const { MESSAGE_TYPES } = require('../../src/server/protocol');
const { encodeMessage, createMessageStream } = require('../../src/common/framing');

jest.setTimeout(10000);

function connect(port) {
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

function waitForClose(conn) {
  return new Promise((resolve) => conn.socket.once('close', resolve));
}

function waitType(messages, type, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const found = messages.find((m) => m.type === type);
      if (found) {
        clearInterval(timer);
        resolve(found);
      } else if (Date.now() - start > timeout) {
        clearInterval(timer);
        reject(new Error(`Timeout waiting for ${type}`));
      }
    }, 25);
  });
}

describe('Server message handling edge cases', () => {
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

  test('rejects join when session not found', async () => {
    const client = await connect(port);
    client.send({ type: MESSAGE_TYPES.JOIN_SESSION_REQUEST, sessionCode: 'NOTREAL' });
    const res = await waitType(client.messages, MESSAGE_TYPES.JOIN_SESSION_RESULT);
    expect(res.success).toBe(false);
    client.socket.destroy();
    await waitForClose(client);
  });

  test('rejects third participant and notifies error', async () => {
    const host = await connect(port);
    host.send({ type: MESSAGE_TYPES.CREATE_SESSION_REQUEST });
    const created = await waitType(host.messages, MESSAGE_TYPES.CREATE_SESSION_RESPONSE);

    const joiner1 = await connect(port);
    joiner1.send({
      type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
      sessionCode: created.sessionCode,
    });
    const firstJoin = await waitType(joiner1.messages, MESSAGE_TYPES.JOIN_SESSION_RESULT);
    expect(firstJoin.success).toBe(true);

    const joiner2 = await connect(port);
    joiner2.send({
      type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
      sessionCode: created.sessionCode,
    });
    const secondJoin = await waitType(joiner2.messages, MESSAGE_TYPES.JOIN_SESSION_RESULT);
    expect(secondJoin.success).toBe(false);

    host.socket.destroy();
    joiner1.socket.destroy();
    joiner2.socket.destroy();
    await Promise.all([waitForClose(host), waitForClose(joiner1), waitForClose(joiner2)]);
  });

  test('sends session closed notification to remaining peer', async () => {
    const host = await connect(port);
    host.send({ type: MESSAGE_TYPES.CREATE_SESSION_REQUEST });
    const created = await waitType(host.messages, MESSAGE_TYPES.CREATE_SESSION_RESPONSE);

    const joiner = await connect(port);
    joiner.send({
      type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
      sessionCode: created.sessionCode,
    });
    await waitType(joiner.messages, MESSAGE_TYPES.JOIN_SESSION_RESULT);
    await waitType(host.messages, MESSAGE_TYPES.PEER_JOINED_NOTIFICATION);

    // Disconnect joiner cleanly and ensure host gets notification.
    joiner.socket.end();
    await waitForClose(joiner);
    const closed = await waitType(host.messages, MESSAGE_TYPES.SESSION_CLOSED_NOTIFICATION, 5000);
    expect(closed.type).toBe(MESSAGE_TYPES.SESSION_CLOSED_NOTIFICATION);
    host.socket.destroy();
    await waitForClose(host);
  });
});
