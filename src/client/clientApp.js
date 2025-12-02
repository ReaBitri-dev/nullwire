// Client application flow for Nullwire. Handles connecting to the relay,
// creating or joining sessions, performing the E2EE handshake, and running an
// interactive terminal chat loop with basic commands.
const net = require('net');
const readline = require('readline');
const { createMessageStream } = require('../common/framing');
const logger = require('../common/logger');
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

const SERVER_HOST = process.env.NULLWIRE_SERVER_HOST || '127.0.0.1';
const SERVER_PORT = Number(process.env.NULLWIRE_SERVER_PORT || 4444);

/**
 * Central state container passed across client helpers. Keeps session metadata,
 * key material, and readline references together to avoid globals.
 * @param {'host'|'join'} role
 * @returns {object}
 */
function createState(role) {
  return {
    role,
    sessionId: null,
    sessionCode: null,
    socket: null,
    keyPair: null,
    peerPublicKey: null,
    sharedSecret: null,
    symmetricKey: null,
    handshakeComplete: false,
    publicKeySent: false,
    rl: null,
    chatLoopStarted: false,
  };
}

/**
 * Establish a TCP connection to the relay server using configured host/port.
 * @returns {Promise<import('net').Socket>}
 */
function connectToServer() {
  return new Promise((resolve, reject) => {
    const socket = net.connect(SERVER_PORT, SERVER_HOST, () => resolve(socket));
    socket.on('error', (err) => reject(err));
  });
}

/**
 * Entry point for the host command: connect, request a new session, wait for peer.
 */
async function startHost() {
  const state = createState('host');
  state.socket = await connectToServer();
  wireSocket(state);
  sendMessage(state.socket, { type: MESSAGE_TYPES.CREATE_SESSION_REQUEST });
}

/**
 * Entry point for the join command: connect and attempt to join a session.
 * @param {string} sessionCode
 */
async function startJoin(sessionCode) {
  const state = createState('join');
  state.sessionCode = sessionCode;
  state.socket = await connectToServer();
  wireSocket(state);
  sendMessage(state.socket, {
    type: MESSAGE_TYPES.JOIN_SESSION_REQUEST,
    sessionCode,
  });
}

/**
 * Wire the socket with framing parser and lifecycle handlers.
 * @param {ReturnType<typeof createState>} state
 */
function wireSocket(state) {
  const { socket } = state;
  createMessageStream(socket, (msg) => handleIncoming(state, msg));
  socket.on('close', () => {
    console.log('Connection closed. Exiting.');
    shutdown(state);
  });
  socket.on('error', (err) => {
    console.error(`Socket error: ${err.message}`);
    shutdown(state);
  });
}

/**
 * Central dispatcher for all incoming server messages.
 * @param {ReturnType<typeof createState>} state
 * @param {any} msg
 */
async function handleIncoming(state, msg) {
  switch (msg.type) {
    case MESSAGE_TYPES.CREATE_SESSION_RESPONSE:
      state.sessionId = msg.sessionId;
      state.sessionCode = msg.sessionCode;
      console.log(`Session created. Share this code with your contact: ${state.sessionCode}`);
      console.log('Waiting for a peer to join...');
      break;
    case MESSAGE_TYPES.JOIN_SESSION_RESULT:
      if (!msg.success) {
        console.error(`Failed to join session: ${msg.reason || 'unknown error'}`);
        shutdown(state, { exitCode: 1 });
        return;
      }
      state.sessionId = msg.sessionId;
      console.log('Joined session. Initiating handshake...');
      beginHandshake(state);
      break;
    case MESSAGE_TYPES.PEER_JOINED_NOTIFICATION:
      console.log('Peer joined. Initiating handshake...');
      beginHandshake(state);
      break;
    case MESSAGE_TYPES.KEY_EXCHANGE_FORWARD:
      state.peerPublicKey = Buffer.from(msg.publicKey, 'base64');
      try {
        await tryFinalizeHandshake(state);
      } catch (err) {
        logger.warn(`Handshake error: ${err.message}`);
      }
      break;
    case MESSAGE_TYPES.CHAT_MESSAGE_FORWARD:
      handleIncomingChat(state, msg);
      break;
    case MESSAGE_TYPES.SESSION_CLOSED_NOTIFICATION:
      console.log('Session closed by peer.');
      shutdown(state);
      break;
    case MESSAGE_TYPES.ERROR_MESSAGE:
      console.error(`Server error: ${msg.code || ''} ${msg.message || ''}`);
      shutdown(state, { exitCode: 1 });
      break;
    default:
      logger.warn(`Unknown message type ${msg.type}`);
  }
}

/**
 * Start the E2EE handshake by generating keys and sending our public key.
 * @param {ReturnType<typeof createState>} state
 */
function beginHandshake(state) {
  if (!state.keyPair) {
    state.keyPair = generateEphemeralKeyPair();
  }
  if (state.publicKeySent) return;
  sendMessage(state.socket, {
    type: MESSAGE_TYPES.KEY_EXCHANGE_MESSAGE,
    publicKey: state.keyPair.publicKey.toString('base64'),
  });
  state.publicKeySent = true;
  tryFinalizeHandshake(state).catch((err) => logger.warn(`Handshake error: ${err.message}`));
}

async function tryFinalizeHandshake(state) {
  if (!state.peerPublicKey || !state.keyPair || state.symmetricKey) return;
  state.sharedSecret = deriveSharedSecret(state.keyPair.privateKey, state.peerPublicKey);
  state.symmetricKey = deriveSymmetricKey(state.sharedSecret);
  const fingerprint = fingerprintFromKey(state.symmetricKey);
  await ensureReadline(state);
  const proceed = await confirmSafety(state, fingerprint);
  if (!proceed) return;
  state.handshakeComplete = true;
  startChatLoop(state);
}

/**
 * Ensure a readline interface exists for interactive commands.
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
 * Ask the user to verify the safety code before enabling chat.
 * @param {ReturnType<typeof createState>} state
 * @param {string} fingerprint
 * @returns {Promise<boolean>} true if user accepts; false if abort.
 */
function confirmSafety(state, fingerprint) {
  return new Promise((resolve) => {
    state.rl.question(
      `Safety code: ${fingerprint}\nConfirm with your peer. Press Enter to continue or type /abort: `,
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
 * Decrypt and print an incoming chat message if the handshake is complete.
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
  } catch (err) {
    logger.warn(`Failed to decrypt message: ${err.message}`);
  }
}

/**
 * Begin the interactive chat loop with command handling.
 * @param {ReturnType<typeof createState>} state
 */
function startChatLoop(state) {
  if (!state.rl || state.chatLoopStarted) return;
  state.chatLoopStarted = true;
  console.log('Secure channel established. Type your message or /quit to exit.');
  state.rl.setPrompt('You: ');
  state.rl.prompt();

  state.rl.on('line', (line) => {
    const input = line.trim();
    if (input.startsWith('/')) {
      handleCommand(state, input);
      state.rl.prompt();
      return;
    }
    if (!state.symmetricKey) {
      console.log('Handshake incomplete; cannot send.');
      state.rl.prompt();
      return;
    }
    const { nonce, ciphertext } = encryptMessage(input, state.symmetricKey);
    sendMessage(state.socket, {
      type: MESSAGE_TYPES.CHAT_MESSAGE,
      sessionId: state.sessionId,
      nonce,
      ciphertext,
    });
    state.rl.prompt();
  });
}

/**
 * Interpret slash commands for control actions.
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
    default:
      console.log('Unknown command.');
  }
}

/**
 * Hard shutdown invoked by /panic or /abort: clears screen and wipes keys.
 * @param {ReturnType<typeof createState>} state
 */
function panicShutdown(state) {
  process.stdout.write('\x1Bc');
  console.log('Panic invoked. Closing connection and wiping keys.');
  shutdown(state, { wipe: true });
}

/**
 * Close resources, wipe key material, and set exit code (does not force exit).
 * @param {ReturnType<typeof createState>} state
 * @param {{ wipe?: boolean, exitCode?: number }} [opts]
 */
function shutdown(state, opts = {}) {
  const { wipe = true, exitCode = 0 } = opts;
  try {
    if (wipe) {
      wipeKey(state.symmetricKey);
      wipeKey(state.sharedSecret);
      wipeKey(state.keyPair?.privateKey);
    }
    if (state.rl) {
      state.rl.close();
    }
    if (state.socket && !state.socket.destroyed) {
      state.socket.end();
      state.socket.destroy();
    }
  } catch (err) {
    logger.warn(`Error during shutdown: ${err.message}`);
  } finally {
    process.exitCode = exitCode;
  }
}

module.exports = {
  startHost,
  startJoin,
};
