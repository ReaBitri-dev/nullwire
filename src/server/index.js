// Nullwire relay server. Maintains ephemeral 1:1 sessions fully in memory and
// blindly forwards key exchange and encrypted chat messages between peers.
const net = require('net');
const logger = require('../common/logger');
const { SessionManager } = require('./sessionManager');
const ClientConnection = require('./clientConnection');
const { MESSAGE_TYPES } = require('./protocol');

const DEFAULT_HOST = process.env.NULLWIRE_HOST || '0.0.0.0';
const DEFAULT_PORT = Number(process.env.NULLWIRE_PORT || 4444);

// Single session manager instance backing the in-memory state.
const sessionManager = new SessionManager();

/**
 * Fetch the peer in a 1:1 session by excluding the sender.
 * @param {import('./sessionManager').Session} session
 * @param {string} clientId
 * @returns {import('./clientConnection')|null}
 */
function getPeer(session, clientId) {
  for (const [id, client] of session.clients.entries()) {
    if (id !== clientId) return client;
  }
  return null;
}

/**
 * Handle CREATE_SESSION_REQUEST from a client and reply with session metadata.
 * @param {import('./clientConnection')} client
 */
function handleCreateSession(client) {
  if (client.session) {
    client.send({
      type: MESSAGE_TYPES.ERROR_MESSAGE,
      code: 'ALREADY_IN_SESSION',
      message: 'Client already in session',
    });
    return;
  }
  const session = sessionManager.createSession(client);
  client.session = session;
  client.send({
    type: MESSAGE_TYPES.CREATE_SESSION_RESPONSE,
    sessionId: session.id,
    sessionCode: session.code,
  });
}

/**
 * Handle JOIN_SESSION_REQUEST from a client.
 * @param {import('./clientConnection')} client
 * @param {any} msg
 */
function handleJoinSession(client, msg) {
  if (client.session) {
    client.send({
      type: MESSAGE_TYPES.ERROR_MESSAGE,
      code: 'ALREADY_IN_SESSION',
      message: 'Client already in session',
    });
    return;
  }
  const { sessionCode } = msg;
  const normalizedCode = typeof sessionCode === 'string' ? sessionCode.trim().toUpperCase() : null;
  if (!normalizedCode) {
    client.send({
      type: MESSAGE_TYPES.JOIN_SESSION_RESULT,
      success: false,
      reason: 'Missing sessionCode',
    });
    return;
  }
  const session = sessionManager.findByCode(normalizedCode);
  if (!session) {
    client.send({
      type: MESSAGE_TYPES.JOIN_SESSION_RESULT,
      success: false,
      reason: 'Session not found',
    });
    return;
  }
  const result = sessionManager.addClientToSession(session, client);
  if (!result.ok) {
    client.send({
      type: MESSAGE_TYPES.JOIN_SESSION_RESULT,
      success: false,
      reason: result.reason || 'Session unavailable',
    });
    return;
  }
  client.session = session;
  client.send({
    type: MESSAGE_TYPES.JOIN_SESSION_RESULT,
    success: true,
    sessionId: session.id,
  });
  const peer = getPeer(session, client.id);
  if (peer) {
    peer.send({
      type: MESSAGE_TYPES.PEER_JOINED_NOTIFICATION,
      clientId: client.id,
    });
  }
}

/**
 * Forward a client's public key to its peer for E2EE handshake.
 * @param {import('./clientConnection')} client
 * @param {any} msg
 */
function handleKeyExchange(client, msg) {
  const session = client.session;
  if (!session) return;
  const peer = getPeer(session, client.id);
  if (!peer) return;
  peer.send({
    type: MESSAGE_TYPES.KEY_EXCHANGE_FORWARD,
    fromClientId: client.id,
    publicKey: msg.publicKey,
  });
}

/**
 * Forward encrypted chat messages to the peer, validating session membership.
 * @param {import('./clientConnection')} client
 * @param {any} msg
 */
function handleChatMessage(client, msg) {
  const session = client.session;
  if (!session || msg.sessionId !== session.id) {
    client.send({
      type: MESSAGE_TYPES.ERROR_MESSAGE,
      code: 'INVALID_SESSION',
      message: 'Client not part of session',
    });
    return;
  }
  const peer = getPeer(session, client.id);
  if (!peer) {
    client.send({
      type: MESSAGE_TYPES.ERROR_MESSAGE,
      code: 'NO_PEER',
      message: 'Peer not connected',
    });
    return;
  }
  peer.send({
    type: MESSAGE_TYPES.CHAT_MESSAGE_FORWARD,
    fromClientId: client.id,
    nonce: msg.nonce,
    ciphertext: msg.ciphertext,
  });
}

/**
 * Route incoming messages by type.
 * @param {import('./clientConnection')} client
 * @param {any} msg
 */
function handleMessage(client, msg) {
  switch (msg.type) {
    case MESSAGE_TYPES.CREATE_SESSION_REQUEST:
      return handleCreateSession(client);
    case MESSAGE_TYPES.JOIN_SESSION_REQUEST:
      return handleJoinSession(client, msg);
    case MESSAGE_TYPES.KEY_EXCHANGE_MESSAGE:
      return handleKeyExchange(client, msg);
    case MESSAGE_TYPES.CHAT_MESSAGE:
      return handleChatMessage(client, msg);
    default:
      client.send({
        type: MESSAGE_TYPES.ERROR_MESSAGE,
        code: 'UNKNOWN_TYPE',
        message: 'Unsupported message type',
      });
  }
}

/**
 * Clean up client and notify remaining peer when a socket closes.
 * @param {import('./clientConnection')} client
 */
function cleanupClient(client) {
  const session = client.session;
  sessionManager.removeClient(client);
  if (session) {
    const peer = getPeer(session, client.id);
    if (peer) {
      peer.send({ type: MESSAGE_TYPES.SESSION_CLOSED_NOTIFICATION });
    }
  }
}

const server = net.createServer((socket) => {
  const client = new ClientConnection(socket);
  logger.info(`Client connected ${client.id}`);
  client.onMessage = (msg) => handleMessage(client, msg);

  socket.on('close', () => {
    cleanupClient(client);
    logger.info(`Client disconnected ${client.id}`);
  });
});

server.on('error', (err) => {
  logger.error(`Server error: ${err.message}`);
});

/**
 * Start the relay server on the given host/port.
 * @param {{ host?: string, port?: number }} [opts]
 * @returns {import('net').Server}
 */
function startServer(opts = {}) {
  const host = opts.host ?? DEFAULT_HOST;
  const port = typeof opts.port === 'number' ? opts.port : DEFAULT_PORT;
  server.listen(port, host, () => {
    logger.info(`Nullwire relay listening on ${host}:${port}`);
  });
  return server;
}

// Auto-start when invoked directly; exported startServer is used in tests.
if (require.main === module) {
  startServer();
}

module.exports = {
  startServer,
};
