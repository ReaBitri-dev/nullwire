// SessionManager tracks ephemeral sessions entirely in memory. No persistence is
// used; sessions vanish when both clients disconnect.
const crypto = require('crypto');
const logger = require('../common/logger');

function randomId(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

/**
 * Generate a short human-shareable session code. The formatting with hyphens
 * improves readability when exchanged verbally.
 * @returns {string}
 */
function generateSessionCode() {
  const raw = crypto.randomBytes(5).toString('hex').toUpperCase(); // 10 hex chars
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

class Session {
  /**
   * Represents an in-memory chat session. No persistence; once both clients
   * disconnect the session is discarded.
   * @param {import('./clientConnection')} hostClient - First client creating the session.
   */
  constructor(hostClient) {
    this.id = randomId(12);
    this.code = generateSessionCode();
    this.clients = new Map();
    this.createdAt = new Date();
    this.lastActivity = new Date();
    this.addClient(hostClient);
  }

  addClient(client) {
    this.clients.set(client.id, client);
    this.touch();
  }

  /**
   * Remove a client by ID and update activity timestamp.
   * @param {string} clientId
   */
  removeClient(clientId) {
    this.clients.delete(clientId);
    this.touch();
  }

  touch() {
    this.lastActivity = new Date();
  }
}

class SessionManager {
  constructor() {
    this.sessionsById = new Map();
    this.sessionsByCode = new Map();
  }

  /**
   * Create a new session and track it by both ID and human-friendly code.
   * @param {import('./clientConnection')} hostClient
   * @returns {Session}
   */
  createSession(hostClient) {
    const session = new Session(hostClient);
    this.sessionsById.set(session.id, session);
    this.sessionsByCode.set(session.code, session);
    logger.info(`Session created ${session.id} (${session.code})`);
    return session;
  }

  /**
   * Look up a session by human-friendly code.
   * @param {string} code
   * @returns {Session|undefined}
   */
  findByCode(code) {
    return this.sessionsByCode.get(code);
  }

  /**
   * Add a client to a session if capacity allows.
   * @param {Session} session
   * @param {import('./clientConnection')} client
   * @returns {{ ok: boolean, reason?: string }}
   */
  addClientToSession(session, client) {
    if (session.clients.size >= 2) {
      return { ok: false, reason: 'Session is full' };
    }
    session.addClient(client);
    return { ok: true };
  }

  /**
   * Remove a client from its session and destroy the session if empty.
   * @param {import('./clientConnection')} client
   */
  removeClient(client) {
    const session = client.session;
    if (!session) return;
    session.removeClient(client.id);
    client.session = null;
    if (session.clients.size === 0) {
      this.destroySession(session);
    }
  }

  /**
   * Destroy a session and remove all references.
   * @param {Session} session
   */
  destroySession(session) {
    this.sessionsById.delete(session.id);
    this.sessionsByCode.delete(session.code);
    logger.info(`Session destroyed ${session.id}`);
  }
}

module.exports = {
  SessionManager,
};
