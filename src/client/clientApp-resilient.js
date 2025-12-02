// Enhanced client application with connection resilience and retry logic.
// Drop-in replacement for clientApp.js with automatic reconnection support.

const readline = require('readline');
const { ConnectionManager, ConnectionState } = require('./connectionManager');
const { createMessageStream } = require('../common/framing');
const { getLogger } = require('../common/logger-enhanced');
const { getValidator } = require('../common/validator');
const { fingerprintFromKey } = require('../common/fingerprint');
const {
  generateEphemeralKeyPair,
  deriveSharedSecret,
  deriveSymmetricKey,
  encryptMessage,
  decryptMessage,
  wipeKey,
} = require('./crypto');
const { MESSAGE_TYPES, sendMessage } = require('./protocolClient');

const logger = getLogger('client-app');
const validator = getValidator();

/**
 * Create application state with connection manager.
 * @param {'host'|'join'} role
 * @returns {object}
 */
function createState(role) {
  return {
    role,
    sessionId: null,
    sessionCode: null,
    connectionManager: null,
    socket: null,
    keyPair: null,
    peerPublicKey: null,
    sharedSecret: null,
    symmetricKey: null,
    handshakeComplete: false,
    publicKeySent: false,
    rl: null,
    chatLoopStarted: false,
    reconnecting: false,
    sessionEstablished: false,
  };
}

/**
 * Entry point for host command with resilient connection.
 */
async function startHost() {
  const state = createState('host');
  state.connectionManager = new ConnectionManager();

  setupConnectionManager(state);

  try {
    const socket = await state.connectionManager.connect();
    state.socket = socket;
    wireSocket(state);
    sendMessage(socket, { type: MESSAGE_TYPES.CREATE_SESSION_REQUEST });
  } catch (error) {
    console.error(`Failed to connect: ${error.message}`);
    logger.error('Initial connection failed', { error: error.message });
    process.exit(1);
  }
}

/**
 * Entry point for join command with resilient connection.
 * @param {string} sessionCode
 */
async function startJoin(sessionCode) {
  const state = createState('join');

  try {
    state.sessionCode = validator.validateSessionCode(sessionCode);
  } catch (error) {
    console.error(`Invalid session code: ${error.message}`);
    process.exit(1);
  }

  state.connectionManager = new ConnectionManager();
  setupConnectionManager(state);

  try {
    const socket = await state.connectionManager.connect();
    state.socket = socket;
    wireSocket(state);
    sendMessage(socket, {
      type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
      sessionCode: state.sessionCode,
    });
  } catch (error) {
    console.error(`Failed to connect: ${error.message}`);
    logger.error('Initial connection failed', { error: error.message });
    process.exit(1);
  }
}

/**
 * Setup connection manager event handlers.
 * @param {ReturnType<typeof createState>} state
 */
function setupConnectionManager(state) {
  const { connectionManager } = state;

  connectionManager.on('connecting', (info) => {
    logger.info('Connecting to server', info);
    if (state.reconnecting) {
      console.log('Reconnecting to server...');
    }
  });

  connectionManager.on('connected', (socket) => {
    logger.info('Connected to server');
    state.socket = socket;
    state.reconnecting = false;

    if (!state.sessionEstablished) {
      console.log('Connected to server.');
    } else {
      console.log('\nReconnected! Restoring session...');
      restoreSession(state);
    }

    wireSocket(state);
  });

  connectionManager.on('disconnected', () => {
    logger.warn('Disconnected from server');
    state.socket = null;

    if (state.chatLoopStarted && state.rl) {
      console.log('\nDisconnected from server.');
      state.rl.pause();
    }
  });

  connectionManager.on('reconnecting', ({ delay, attempt }) => {
    logger.info('Scheduling reconnection', { delay, attempt });
    state.reconnecting = true;

    if (state.chatLoopStarted) {
      console.log(
        `\nConnection lost. Reconnecting in ${Math.round(delay / 1000)}s (attempt ${attempt})...`
      );
    }
  });

  connectionManager.on('failed', (error) => {
    logger.error('Connection failed permanently', { error: error.message });
    console.error('\nConnection failed. Could not reconnect to server.');
    shutdown(state, { exitCode: 1 });
  });

  connectionManager.on('heartbeat-missed', (count) => {
    logger.warn('Heartbeat missed', { count });
  });

  connectionManager.on('heartbeat', () => {
    logger.trace('Heartbeat received');
  });

  connectionManager.on('send-ping', () => {
    if (state.socket) {
      sendMessage(state.socket, { type: MESSAGE_TYPES.PING });
    }
  });

  connectionManager.on('error', (error) => {
    logger.error('Connection manager error', { error: error.message });
  });

  connectionManager.on('socket-error', (error) => {
    logger.error('Socket error', { error: error.message, code: error.code });
  });
}

/**
 * Restore session after reconnection.
 * @param {ReturnType<typeof createState>} state
 */
function restoreSession(state) {
  if (state.role === 'host' && state.sessionId) {
    // For host, we already have session ID, just need to rejoin
    logger.info('Restoring host session', { sessionId: state.sessionId });
  } else if (state.role === 'join' && state.sessionCode) {
    // For join, attempt to rejoin with session code
    logger.info('Restoring join session', { sessionCode: state.sessionCode });
    sendMessage(state.socket, {
      type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
      sessionCode: state.sessionCode,
    });
  }

  // Restart handshake if keys were established
  if (state.keyPair && !state.handshakeComplete) {
    logger.info('Restarting handshake after reconnection');
    beginHandshake(state);
  }

  // Resume chat if it was active
  if (state.chatLoopStarted && state.rl && state.handshakeComplete) {
    console.log('Session restored. You can continue chatting.');
    state.rl.resume();
    state.rl.prompt();
  }
}

/**
 * Wire socket with message stream and handlers.
 * @param {ReturnType<typeof createState>} state
 */
function wireSocket(state) {
  const { socket } = state;
  if (!socket) return;

  createMessageStream(socket, (msg) => handleIncoming(state, msg));

  // Note: Don't add close/error handlers here
  // ConnectionManager already handles these
}

/**
 * Handle incoming messages from server.
 * @param {ReturnType<typeof createState>} state
 * @param {any} msg
 */
async function handleIncoming(state, msg) {
  try {
    validator.validateProtocolMessage(msg);
  } catch (error) {
    logger.warn('Invalid protocol message', { error: error.message });
    return;
  }

  logger.debug('Message received', { type: msg.type });

  switch (msg.type) {
    case MESSAGE_TYPES.CREATE_SESSION_RESPONSE:
      state.sessionId = msg.sessionId;
      state.sessionCode = msg.sessionCode;
      state.sessionEstablished = true;
      console.log(`Session created. Share this code with your contact: ${state.sessionCode}`);
      console.log('Waiting for a peer to join...');
      logger.info('Session created', {
        sessionId: state.sessionId,
        sessionCode: state.sessionCode,
      });
      break;

    case MESSAGE_TYPES.JOIN_SESSION_RESULT:
      if (!msg.success) {
        console.error(`Failed to join session: ${msg.reason || 'unknown error'}`);
        logger.error('Join session failed', { reason: msg.reason });
        shutdown(state, { exitCode: 1 });
        return;
      }
      state.sessionId = msg.sessionId;
      state.sessionEstablished = true;
      console.log('Joined session. Initiating handshake...');
      logger.info('Session joined', { sessionId: state.sessionId });
      beginHandshake(state);
      break;

    case MESSAGE_TYPES.PEER_JOINED_NOTIFICATION:
      console.log('Peer joined. Initiating handshake...');
      logger.info('Peer joined session');
      beginHandshake(state);
      break;

    case MESSAGE_TYPES.KEY_EXCHANGE_FORWARD:
      state.peerPublicKey = Buffer.from(msg.publicKey, 'base64');
      logger.info('Peer public key received');
      try {
        await tryFinalizeHandshake(state);
      } catch (err) {
        logger.warn('Handshake error', { error: err.message });
      }
      break;

    case MESSAGE_TYPES.CHAT_MESSAGE_FORWARD:
      handleIncomingChat(state, msg);
      break;

    case MESSAGE_TYPES.SESSION_CLOSED_NOTIFICATION:
      console.log('\nSession closed by peer.');
      logger.info('Session closed by peer');
      shutdown(state);
      break;

    case MESSAGE_TYPES.ERROR_MESSAGE:
      console.error(`Server error: ${msg.code || ''} ${msg.message || ''}`);
      logger.error('Server error', { code: msg.code, message: msg.message });
      if (msg.code === 'CONNECTION_TIMEOUT') {
        // Allow reconnection for timeout errors
        return;
      }
      shutdown(state, { exitCode: 1 });
      break;

    case MESSAGE_TYPES.PING:
      // Respond with pong
      if (state.socket) {
        sendMessage(state.socket, { type: MESSAGE_TYPES.PONG });
      }
      break;

    case MESSAGE_TYPES.PONG:
      // Notify connection manager
      state.connectionManager.receivedPong();
      break;

    default:
      logger.warn('Unknown message type', { type: msg.type });
  }
}

/**
 * Begin E2EE handshake.
 * @param {ReturnType<typeof createState>} state
 */
function beginHandshake(state) {
  if (!state.keyPair) {
    state.keyPair = generateEphemeralKeyPair();
    logger.info('Ephemeral keypair generated');
  }

  if (state.publicKeySent) return;

  sendMessage(state.socket, {
    type: MESSAGE_TYPES.KEY_EXCHANGE_MESSAGE,
    publicKey: state.keyPair.publicKey.toString('base64'),
  });
  state.publicKeySent = true;

  logger.info('Public key sent to peer');

  tryFinalizeHandshake(state).catch((err) =>
    logger.warn('Handshake error', { error: err.message })
  );
}

/**
 * Finalize handshake when both keys are available.
 * @param {ReturnType<typeof createState>} state
 */
async function tryFinalizeHandshake(state) {
  if (!state.peerPublicKey || !state.keyPair || state.symmetricKey) return;

  state.sharedSecret = deriveSharedSecret(state.keyPair.privateKey, state.peerPublicKey);
  state.symmetricKey = deriveSymmetricKey(state.sharedSecret);

  const fingerprint = fingerprintFromKey(state.symmetricKey);

  logger.info('Symmetric key derived', {
    fingerprintLength: fingerprint.length,
  });

  await ensureReadline(state);
  const proceed = await confirmSafety(state, fingerprint);

  if (!proceed) return;

  state.handshakeComplete = true;
  logger.info('Handshake complete');
  startChatLoop(state);
}

/**
 * Ensure readline interface exists.
 * @param {ReturnType<typeof createState>} state
 */
async function ensureReadline(state) {
  if (state.rl) return;

  state.rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
}

/**
 * Ask user to verify safety code.
 * @param {ReturnType<typeof createState>} state
 * @param {string} fingerprint
 * @returns {Promise<boolean>}
 */
function confirmSafety(state, fingerprint) {
  return new Promise((resolve) => {
    state.rl.question(
      `\nSafety code: ${fingerprint}\nConfirm with your peer. Press Enter to continue or type /abort: `,
      (answer) => {
        if (answer.trim() === '/abort') {
          panicShutdown(state);
          resolve(false);
          return;
        }
        resolve(true);
      }
    );
  });
}

/**
 * Handle incoming chat message.
 * @param {ReturnType<typeof createState>} state
 * @param {any} msg
 */
function handleIncomingChat(state, msg) {
  if (!state.symmetricKey) {
    logger.warn('Received message before handshake complete');
    return;
  }

  try {
    const plaintext = decryptMessage(msg.ciphertext, msg.nonce, state.symmetricKey);
    process.stdout.write(`\nPeer: ${plaintext}\n`);

    if (state.rl) state.rl.prompt(true);

    logger.debug('Message decrypted and displayed');
  } catch (err) {
    logger.warn('Failed to decrypt message', { error: err.message });
    console.log('\n[Failed to decrypt message]');
    if (state.rl) state.rl.prompt(true);
  }
}

/**
 * Start interactive chat loop.
 * @param {ReturnType<typeof createState>} state
 */
function startChatLoop(state) {
  if (!state.rl || state.chatLoopStarted) return;

  state.chatLoopStarted = true;
  console.log('\nSecure channel established. Type your message or /quit to exit.');
  state.rl.setPrompt('You: ');
  state.rl.prompt();

  state.rl.on('line', (line) => {
    const input = line.trim();

    if (input.startsWith('/')) {
      handleCommand(state, input);
      state.rl.prompt();
      return;
    }

    if (!state.connectionManager.isConnected()) {
      console.log('Not connected. Please wait for reconnection...');
      state.rl.prompt();
      return;
    }

    if (!state.symmetricKey) {
      console.log('Handshake incomplete; cannot send.');
      state.rl.prompt();
      return;
    }

    if (input.length === 0) {
      state.rl.prompt();
      return;
    }

    try {
      const sanitized = validator.validateChatMessage(input);
      const { nonce, ciphertext } = encryptMessage(sanitized, state.symmetricKey);

      sendMessage(state.socket, {
        type: MESSAGE_TYPES.CHAT_MESSAGE,
        sessionId: state.sessionId,
        nonce,
        ciphertext,
      });

      logger.debug('Message sent');
    } catch (error) {
      console.log(`Error: ${error.message}`);
      logger.error('Failed to send message', { error: error.message });
    }

    state.rl.prompt();
  });
}

/**
 * Handle slash commands.
 * @param {ReturnType<typeof createState>} state
 * @param {string} command
 */
function handleCommand(state, command) {
  switch (command) {
    case '/quit':
      console.log('Exiting.');
      shutdown(state);
      break;

    case '/clear':
      process.stdout.write('\x1Bc');
      break;

    case '/panic':
    case '/abort':
      panicShutdown(state);
      break;

    case '/status':
      showStatus(state);
      break;

    case '/reconnect':
      if (state.connectionManager.isConnected()) {
        console.log('Already connected.');
      } else {
        console.log('Manually triggering reconnection...');
        state.connectionManager.connect().catch((err) => {
          console.log(`Reconnection failed: ${err.message}`);
        });
      }
      break;

    default:
      console.log('Unknown command. Available: /quit, /clear, /panic, /status, /reconnect');
  }
}

/**
 * Show connection status.
 * @param {ReturnType<typeof createState>} state
 */
function showStatus(state) {
  const stats = state.connectionManager.getStats();
  console.log('\nConnection Status:');
  console.log(`  State: ${stats.state}`);
  console.log(`  Connected: ${stats.connected}`);
  console.log(`  Circuit Breaker: ${stats.circuitBreaker}`);
  console.log(`  Reconnection Attempts: ${stats.attempt}`);
  console.log(`  Health: ${JSON.stringify(stats.health, null, 2)}`);
  console.log('');
}

/**
 * Panic shutdown - clear screen and wipe keys.
 * @param {ReturnType<typeof createState>} state
 */
function panicShutdown(state) {
  process.stdout.write('\x1Bc');
  console.log('Panic invoked. Closing connection and wiping keys.');
  shutdown(state, { wipe: true });
}

/**
 * Clean shutdown.
 * @param {ReturnType<typeof createState>} state
 * @param {object} opts
 */
function shutdown(state, opts = {}) {
  const { wipe = true, exitCode = 0 } = opts;

  logger.info('Shutting down', { wipe, exitCode });

  try {
    if (wipe) {
      wipeKey(state.symmetricKey);
      wipeKey(state.sharedSecret);
      wipeKey(state.keyPair?.privateKey);
      logger.info('Keys wiped from memory');
    }

    if (state.rl) {
      state.rl.close();
    }

    if (state.connectionManager) {
      state.connectionManager.disconnect(true);
    }
  } catch (err) {
    logger.warn('Error during shutdown', { error: err.message });
  } finally {
    process.exitCode = exitCode;
    // Give time for cleanup
    setTimeout(() => process.exit(exitCode), 100);
  }
}

module.exports = {
  startHost,
  startJoin,
};
