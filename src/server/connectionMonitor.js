// Server-side connection monitoring and health management.
// Tracks client health, detects stale connections, and manages timeouts.

const EventEmitter = require('events');
const { getConfig } = require('../common/config');
const { getLogger } = require('../common/logger-enhanced');
const { getMetrics } = require('../common/metrics');

const logger = getLogger('connection-monitor');
const metrics = getMetrics();

/**
 * Connection health tracker for a single client.
 */
class ClientHealth {
  /**
   * Create a client health tracker.
   * @param {string} clientId
   * @param {object} options
   */
  constructor(clientId, options = {}) {
    this.clientId = clientId;
    this.createdAt = Date.now();
    this.lastActivity = Date.now();
    this.lastPing = null;
    this.lastPong = null;
    this.missedPongs = 0;
    this.messageCount = 0;
    this.bytesSent = 0;
    this.bytesReceived = 0;
    this.timeout = options.timeout || 300000; // 5 minutes default
    this.maxMissedPongs = options.maxMissedPongs || 3;
  }

  /**
   * Record activity (message sent/received).
   * @param {number} bytes
   */
  recordActivity(bytes = 0) {
    this.lastActivity = Date.now();
    this.messageCount++;
    this.bytesReceived += bytes;
  }

  /**
   * Record sent data.
   * @param {number} bytes
   */
  recordSent(bytes = 0) {
    this.bytesSent += bytes;
  }

  /**
   * Record sent ping.
   */
  recordPing() {
    this.lastPing = Date.now();
  }

  /**
   * Record received pong.
   */
  recordPong() {
    this.lastPong = Date.now();
    this.missedPongs = 0;
  }

  /**
   * Record missed pong.
   */
  recordMissedPong() {
    this.missedPongs++;
  }

  /**
   * Check if connection is stale (no activity).
   * @returns {boolean}
   */
  isStale() {
    const idle = Date.now() - this.lastActivity;
    return idle > this.timeout;
  }

  /**
   * Check if connection is unhealthy (too many missed pongs).
   * @returns {boolean}
   */
  isUnhealthy() {
    return this.missedPongs >= this.maxMissedPongs;
  }

  /**
   * Get health status.
   * @returns {object}
   */
  getStatus() {
    const now = Date.now();
    return {
      clientId: this.clientId,
      age: now - this.createdAt,
      idle: now - this.lastActivity,
      messageCount: this.messageCount,
      bytesSent: this.bytesSent,
      bytesReceived: this.bytesReceived,
      lastPing: this.lastPing,
      lastPong: this.lastPong,
      missedPongs: this.missedPongs,
      isStale: this.isStale(),
      isUnhealthy: this.isUnhealthy(),
    };
  }
}

/**
 * Connection monitor for all server connections.
 */
class ConnectionMonitor extends EventEmitter {
  /**
   * Create a connection monitor.
   * @param {object} options
   */
  constructor(options = {}) {
    super();

    const config = getConfig();

    this.clients = new Map();
    this.pingInterval = options.pingInterval || config.server?.keepAliveInterval || 30000;
    this.staleCheckInterval = options.staleCheckInterval || 60000; // 1 minute
    this.connectionTimeout =
      options.connectionTimeout || config.server?.connectionTimeout || 300000;
    this.maxMissedPongs = options.maxMissedPongs || 3;

    this.pingTimer = null;
    this.staleCheckTimer = null;
    this.active = false;
  }

  /**
   * Start monitoring.
   */
  start() {
    if (this.active) return;

    this.active = true;

    logger.info('Connection monitor started', {
      pingInterval: this.pingInterval,
      staleCheckInterval: this.staleCheckInterval,
      connectionTimeout: this.connectionTimeout,
    });

    // Start ping timer
    this.pingTimer = setInterval(() => {
      this._sendPings();
    }, this.pingInterval);

    // Start stale connection checker
    this.staleCheckTimer = setInterval(() => {
      this._checkStaleConnections();
    }, this.staleCheckInterval);
  }

  /**
   * Stop monitoring.
   */
  stop() {
    this.active = false;

    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }

    if (this.staleCheckTimer) {
      clearInterval(this.staleCheckTimer);
      this.staleCheckTimer = null;
    }

    logger.info('Connection monitor stopped');
  }

  /**
   * Add a client to monitor.
   * @param {string} clientId
   * @param {object} client - Client connection object
   */
  addClient(clientId, client) {
    const health = new ClientHealth(clientId, {
      timeout: this.connectionTimeout,
      maxMissedPongs: this.maxMissedPongs,
    });

    this.clients.set(clientId, {
      health,
      client,
    });

    logger.debug('Client added to monitor', { clientId });
    this.emit('client-added', clientId);
  }

  /**
   * Remove a client from monitoring.
   * @param {string} clientId
   */
  removeClient(clientId) {
    this.clients.delete(clientId);
    logger.debug('Client removed from monitor', { clientId });
    this.emit('client-removed', clientId);
  }

  /**
   * Record client activity.
   * @param {string} clientId
   * @param {number} bytes
   */
  recordActivity(clientId, bytes = 0) {
    const entry = this.clients.get(clientId);
    if (entry) {
      entry.health.recordActivity(bytes);
    }
  }

  /**
   * Record sent data to client.
   * @param {string} clientId
   * @param {number} bytes
   */
  recordSent(clientId, bytes = 0) {
    const entry = this.clients.get(clientId);
    if (entry) {
      entry.health.recordSent(bytes);
    }
  }

  /**
   * Record received pong from client.
   * @param {string} clientId
   */
  recordPong(clientId) {
    const entry = this.clients.get(clientId);
    if (entry) {
      entry.health.recordPong();
      logger.trace('Pong received', { clientId });
    }
  }

  /**
   * Send pings to all connected clients.
   * @private
   */
  _sendPings() {
    if (!this.active) return;

    logger.trace('Sending pings to clients', { count: this.clients.size });

    for (const [clientId, entry] of this.clients.entries()) {
      try {
        entry.health.recordPing();

        // Send ping message
        entry.client.send({
          type: 'PING',
          timestamp: Date.now(),
        });

        // Schedule pong timeout check
        setTimeout(() => {
          this._checkPongTimeout(clientId);
        }, 10000); // 10 second timeout for pong
      } catch (error) {
        logger.warn('Failed to send ping', {
          clientId,
          error: error.message,
        });
      }
    }
  }

  /**
   * Check if client responded to ping.
   * @param {string} clientId
   * @private
   */
  _checkPongTimeout(clientId) {
    const entry = this.clients.get(clientId);
    if (!entry) return;

    const { health, client } = entry;

    // Check if pong was received after ping
    if (!health.lastPong || health.lastPong < health.lastPing) {
      health.recordMissedPong();

      logger.warn('Client missed pong', {
        clientId,
        missedCount: health.missedPongs,
        max: health.maxMissedPongs,
      });

      metrics.recordSecurityEvent('missed_pong');
      this.emit('missed-pong', clientId, health.missedPongs);

      // Check if unhealthy
      if (health.isUnhealthy()) {
        logger.error('Client unhealthy - closing connection', {
          clientId,
          missedPongs: health.missedPongs,
        });

        this.emit('unhealthy-client', clientId);

        try {
          client.send({
            type: 'ERROR_MESSAGE',
            code: 'CONNECTION_TIMEOUT',
            message: 'Connection health check failed',
          });
          client.close();
        } catch (error) {
          logger.warn('Error closing unhealthy client', {
            clientId,
            error: error.message,
          });
        }

        this.removeClient(clientId);
      }
    }
  }

  /**
   * Check for stale connections.
   * @private
   */
  _checkStaleConnections() {
    if (!this.active) return;

    logger.trace('Checking for stale connections', {
      count: this.clients.size,
    });

    for (const [clientId, entry] of this.clients.entries()) {
      const { health, client } = entry;

      if (health.isStale()) {
        logger.warn('Stale connection detected', {
          clientId,
          idle: Date.now() - health.lastActivity,
          timeout: health.timeout,
        });

        metrics.recordSecurityEvent('stale_connection');
        this.emit('stale-connection', clientId);

        try {
          client.send({
            type: 'ERROR_MESSAGE',
            code: 'CONNECTION_TIMEOUT',
            message: 'Connection idle timeout',
          });
          client.close();
        } catch (error) {
          logger.warn('Error closing stale connection', {
            clientId,
            error: error.message,
          });
        }

        this.removeClient(clientId);
      }
    }
  }

  /**
   * Get health status for a client.
   * @param {string} clientId
   * @returns {object|null}
   */
  getClientHealth(clientId) {
    const entry = this.clients.get(clientId);
    return entry ? entry.health.getStatus() : null;
  }

  /**
   * Get health status for all clients.
   * @returns {object[]}
   */
  getAllClientHealth() {
    const statuses = [];
    for (const [clientId, entry] of this.clients.entries()) {
      statuses.push(entry.health.getStatus());
    }
    return statuses;
  }

  /**
   * Get monitoring statistics.
   * @returns {object}
   */
  getStats() {
    let totalMessages = 0;
    let totalBytesSent = 0;
    let totalBytesReceived = 0;
    let staleCount = 0;
    let unhealthyCount = 0;

    for (const [, entry] of this.clients.entries()) {
      const health = entry.health;
      totalMessages += health.messageCount;
      totalBytesSent += health.bytesSent;
      totalBytesReceived += health.bytesReceived;
      if (health.isStale()) staleCount++;
      if (health.isUnhealthy()) unhealthyCount++;
    }

    return {
      activeClients: this.clients.size,
      totalMessages,
      totalBytesSent,
      totalBytesReceived,
      staleConnections: staleCount,
      unhealthyConnections: unhealthyCount,
      monitoring: this.active,
    };
  }

  /**
   * Get count of active clients.
   * @returns {number}
   */
  getActiveCount() {
    return this.clients.size;
  }
}

module.exports = {
  ConnectionMonitor,
  ClientHealth,
};
