/* =========================
   SILENCE SERVER LOGGER
   ========================= */

jest.mock('../../src/common/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
}));

const net = require('net');

const { startServer } = require('../../src/server/index');
const { MESSAGE_TYPES } = require('../../src/server/protocol');
const { encodeMessage, createMessageStream } = require('../../src/common/framing');

jest.setTimeout(15000);

/* =========================
   Helpers
   ========================= */

function onceMessage(queue, predicate, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();

    const tick = () => {
      const idx = queue.findIndex((m) => predicate(m));
      if (idx !== -1) {
        const msg = queue.splice(idx, 1)[0];
        resolve(msg);
        return;
      }

      if (Date.now() - start > timeoutMs) {
        reject(new Error('Timed out waiting for expected message'));
        return;
      }

      setTimeout(tick, 10);
    };

    tick();
  });
}

function onceAnyMessage(queue, timeoutMs = 2000) {
  return onceMessage(queue, () => true, timeoutMs);
}

function isJoinFailure(msg) {
  return (
    (msg && msg.type === MESSAGE_TYPES.JOIN_SESSION_RESULT && msg.success === false) ||
    (msg && msg.type === MESSAGE_TYPES.ERROR_MESSAGE)
  );
}

/* =========================
   Tests
   ========================= */

describe('integration: 1:1 session lifecycle', () => {
  let server;
  let port;

  let hostSocket;
  let joinSocket;

  beforeAll((done) => {
    server = startServer({ host: '127.0.0.1', port: 0 });
    server.on('listening', () => {
      port = server.address().port;
      done();
    });
  });

  afterEach(() => {
    if (hostSocket) {
      hostSocket.destroy();
      hostSocket.unref?.();
      hostSocket = null;
    }
    if (joinSocket) {
      joinSocket.destroy();
      joinSocket.unref?.();
      joinSocket = null;
    }
  });

  afterAll(() => {
    if (server) {
      try {
        server.close();
      } catch (_) {
        // ignore
      }
      server = null;
    }
  });

  test('host -> join -> message relay -> teardown', async () => {
    const hostMsgs = [];
    const joinMsgs = [];

    hostSocket = net.connect({ host: '127.0.0.1', port });
    createMessageStream(hostSocket, (m) => hostMsgs.push(m));

    hostSocket.write(encodeMessage({ type: MESSAGE_TYPES.CREATE_SESSION_REQUEST }));

    const created = await onceMessage(
      hostMsgs,
      (m) => m.type === MESSAGE_TYPES.CREATE_SESSION_RESPONSE
    );

    joinSocket = net.connect({ host: '127.0.0.1', port });
    createMessageStream(joinSocket, (m) => joinMsgs.push(m));

    joinSocket.write(
      encodeMessage({
        type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
        sessionCode: created.sessionCode,
      })
    );

    const joined = await onceMessage(joinMsgs, (m) => m.type === MESSAGE_TYPES.JOIN_SESSION_RESULT);

    expect(joined.success).toBe(true);

    hostSocket.write(
      encodeMessage({
        type: MESSAGE_TYPES.CHAT_MESSAGE,
        sessionId: created.sessionId,
        nonce: '00',
        ciphertext: 'hello',
      })
    );

    const forwarded = await onceMessage(
      joinMsgs,
      (m) => m.type === MESSAGE_TYPES.CHAT_MESSAGE_FORWARD
    );

    expect(forwarded.ciphertext).toBe('hello');
  });

  test('rejects invalid session code', async () => {
    const msgs = [];

    joinSocket = net.connect({ host: '127.0.0.1', port });
    createMessageStream(joinSocket, (m) => msgs.push(m));

    joinSocket.write(
      encodeMessage({
        type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
        sessionCode: 'INVALID',
      })
    );

    const resp = await onceAnyMessage(msgs, 3000);
    expect(isJoinFailure(resp)).toBe(true);
  });

  test('rejects second joiner', async () => {
    const hostMsgs = [];
    const join1Msgs = [];
    const join2Msgs = [];

    const host = net.connect({ host: '127.0.0.1', port });
    createMessageStream(host, (m) => hostMsgs.push(m));

    host.write(encodeMessage({ type: MESSAGE_TYPES.CREATE_SESSION_REQUEST }));

    const created = await onceMessage(
      hostMsgs,
      (m) => m.type === MESSAGE_TYPES.CREATE_SESSION_RESPONSE
    );

    const join1 = net.connect({ host: '127.0.0.1', port });
    createMessageStream(join1, (m) => join1Msgs.push(m));

    join1.write(
      encodeMessage({
        type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
        sessionCode: created.sessionCode,
      })
    );

    const j1 = await onceMessage(join1Msgs, (m) => m.type === MESSAGE_TYPES.JOIN_SESSION_RESULT);

    expect(j1.success).toBe(true);

    const join2 = net.connect({ host: '127.0.0.1', port });
    createMessageStream(join2, (m) => join2Msgs.push(m));

    join2.write(
      encodeMessage({
        type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
        sessionCode: created.sessionCode,
      })
    );

    const resp = await onceAnyMessage(join2Msgs, 3000);
    expect(isJoinFailure(resp)).toBe(true);

    join2.destroy();
    join1.destroy();
    host.destroy();
  });

  test('notifies host when joiner disconnects', async () => {
    const hostMsgs = [];
    const joinMsgs = [];

    const host = net.connect({ host: '127.0.0.1', port });
    createMessageStream(host, (m) => hostMsgs.push(m));

    host.write(encodeMessage({ type: MESSAGE_TYPES.CREATE_SESSION_REQUEST }));

    const created = await onceMessage(
      hostMsgs,
      (m) => m.type === MESSAGE_TYPES.CREATE_SESSION_RESPONSE
    );

    const joiner = net.connect({ host: '127.0.0.1', port });
    createMessageStream(joiner, (m) => joinMsgs.push(m));

    joiner.write(
      encodeMessage({
        type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
        sessionCode: created.sessionCode,
      })
    );

    await onceMessage(joinMsgs, (m) => m.type === MESSAGE_TYPES.JOIN_SESSION_RESULT);

    joiner.destroy();

    const msg = await onceAnyMessage(hostMsgs, 5000);
    expect(msg).toBeTruthy();

    host.destroy();
  });
});
