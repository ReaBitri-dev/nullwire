// ClientConnection wraps a socket with a stable ID and convenience helpers for
// sending framed JSON messages while tracking session membership.
const crypto = require('crypto');
const { encodeMessage, createMessageStream } = require('../common/framing');
const logger = require('../common/logger');

function randomId(bytes = 12) {
  return crypto.randomBytes(bytes).toString('hex');
}

class ClientConnection {
  /**
   * Lightweight wrapper around a TCP socket for tracking session membership
   * and safe message sending.
   * @param {import('net').Socket} socket - Raw TCP socket.
   */
  constructor(socket) {
    this.id = randomId(8);
    this.socket = socket;
    this.session = null;
    this.peer = null;
    this.onMessage = () => {};
    this.closed = false;
    this._setupListeners();
  }

  _setupListeners() {
    this.socket.on('close', () => {
      this.closed = true;
    });
    this.socket.on('error', (err) => {
      logger.warn(`Socket error for client ${this.id}: ${err.message}`);
    });
    createMessageStream(this.socket, (msg) => {
      try {
        this.onMessage(msg);
      } catch (err) {
        logger.warn(`Handler error for client ${this.id}: ${err.message}`);
        this.close();
      }
    });
  }

  /**
   * Send a framed JSON message.
   * @param {object} obj - JSON-serializable payload.
   */
  send(obj) {
    if (this.closed) return;
    try {
      const payload = encodeMessage(obj);
      this.socket.write(payload);
    } catch (err) {
      logger.warn(`Failed to send to client ${this.id}: ${err.message}`);
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.socket.destroy();
  }
}

module.exports = ClientConnection;
