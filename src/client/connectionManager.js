// Connection manager with resilience, retry logic, and automatic reconnection.
// Implements exponential backoff, health monitoring, and circuit breaker pattern.

const net = require('net');
const EventEmitter = require('events');
const { getConfig } = require('../common/config');
const { getLogger } = require('../common/logger-enhanced');
const { getMetrics } = require('../common/metrics');
const { ConnectionError, TimeoutError } = require('../common/errors');

const logger = getLogger('connection-manager');
const metrics = getMetrics();

/**
 * Connection states.
 */
const ConnectionState = {
  DISCONNECTED: 'DISCONNECTED',
  CONNECTING: 'CONNECTING',
  CONNECTED: 'CONNECTED',
  RECONNECTING: 'RECONNECTING',
  FAILED: 'FAILED',
  CLOSED: 'CLOSED',
};

/**
 * Circuit breaker states.
 */
const CircuitState = {
  CLOSED: 'CLOSED', // Normal operation
  OPEN: 'OPEN', // Failing, reject requests
  HALF_OPEN: 'HALF_OPEN', // Testing if recovered
};

/**
 * Exponential backoff calculator.
 */
class BackoffStrategy {
  /**
   * Create a backoff strategy.
   * @param {object} options
   */
  constructor(options = {}) {
    this.initialDelay = options.initialDelay || 1000;
    this.maxDelay = options.maxDelay || 30000;
    this.multiplier = options.multiplier || 2;
    this.jitter = options.jitter !== false; // Default true
    this.attempt = 0;
  }

  /**
   * Get next delay in milliseconds.
   * @returns {number}
   */
  next() {
    let delay = Math.min(
      this.initialDelay * Math.pow(this.multiplier, this.attempt),
      this.maxDelay
    );

    // Add jitter to prevent thundering herd
    if (this.jitter) {
      delay = delay * (0.5 + Math.random() * 0.5);
    }

    this.attempt++;
    return Math.floor(delay);
  }

  /**
   * Reset backoff state.
   */
  reset() {
    this.attempt = 0;
  }

  /**
   * Get current attempt count.
   * @returns {number}
   */
  getAttempt() {
    return this.attempt;
  }
}

/**
 * Circuit breaker for connection failures.
 */
class CircuitBreaker {
  /**
   * Create a circuit breaker.
   * @param {object} options
   */
  constructor(options = {}) {
    this.failureThreshold = options.failureThreshold || 5;
    this.successThreshold = options.successThreshold || 2;
    this.timeout = options.timeout || 60000; // 1 minute
    this.state = CircuitState.CLOSED;
    this.failures = 0;
    this.successes = 0;
    this.nextAttempt = 0;
  }

  /**
   * Check if request is allowed.
   * @returns {boolean}
   */
  allowRequest() {
    const now = Date.now();

    if (this.state === CircuitState.CLOSED) {
      return true;
    }

    if (this.state === CircuitState.OPEN) {
      if (now >= this.nextAttempt) {
        logger.info('Circuit breaker transitioning to HALF_OPEN');
        this.state = CircuitState.HALF_OPEN;
        this.successes = 0;
        return true;
      }
      return false;
    }

    // HALF_OPEN
    return true;
  }

  /**
   * Record a successful operation.
   */
  recordSuccess() {
    if (this.state === CircuitState.HALF_OPEN) {
      this.successes++;
      if (this.successes >= this.successThreshold) {
        logger.info('Circuit breaker transitioning to CLOSED');
        this.state = CircuitState.CLOSED;
        this.failures = 0;
      }
    } else if (this.state === CircuitState.CLOSED) {
      this.failures = 0;
    }
  }

  /**
   * Record a failed operation.
   */
  recordFailure() {
    this.failures++;

    if (this.state === CircuitState.HALF_OPEN) {
      logger.warn('Circuit breaker transitioning to OPEN (half-open failure)');
      this.trip();
    } else if (this.failures >= this.failureThreshold) {
      logger.warn('Circuit breaker transitioning to OPEN', {
        failures: this.failures,
      });
      this.trip();
    }
  }

  /**
   * Trip the circuit breaker.
   * @private
   */
  trip() {
    this.state = CircuitState.OPEN;
    this.nextAttempt = Date.now() + this.timeout;
    logger.warn('Circuit breaker OPEN', {
      nextAttempt: new Date(this.nextAttempt).toISOString(),
    });
  }

  /**
   * Reset the circuit breaker.
   */
  reset() {
    this.state = CircuitState.CLOSED;
    this.failures = 0;
    this.successes = 0;
    this.nextAttempt = 0;
  }

  /**
   * Get current state.
   * @returns {string}
   */
  getState() {
    return this.state;
  }
}

/**
 * Connection health monitor with heartbeat.
 */
class HealthMonitor extends EventEmitter {
  /**
   * Create a health monitor.
   * @param {object} options
   */
  constructor(options = {}) {
    super();
    this.interval = options.interval || 30000; // 30 seconds
    this.timeout = options.timeout || 10000; // 10 seconds
    this.maxMissed = options.maxMissed || 3;
    this.missedHeartbeats = 0;
    this.lastHeartbeat = null;
    this.timer = null;
    this.pingTimer = null;
    this.active = false;
  }

  /**
   * Start monitoring.
   * @param {Function} sendPing - Function to send ping
   */
  start(sendPing) {
    if (this.active) return;

    this.active = true;
    this.missedHeartbeats = 0;
    this.lastHeartbeat = Date.now();
    this.sendPing = sendPing;

    logger.debug('Health monitor started');

    // Send periodic pings
    this.timer = setInterval(() => {
      this._sendHeartbeat();
    }, this.interval);
  }

  /**
   * Stop monitoring.
   */
  stop() {
    this.active = false;

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    if (this.pingTimer) {
      clearTimeout(this.pingTimer);
      this.pingTimer = null;
    }

    logger.debug('Health monitor stopped');
  }

  /**
   * Record a received pong.
   */
  recordPong() {
    if (!this.active) return;

    this.lastHeartbeat = Date.now();
    this.missedHeartbeats = 0;

    if (this.pingTimer) {
      clearTimeout(this.pingTimer);
      this.pingTimer = null;
    }

    logger.trace('Heartbeat received');
    this.emit('healthy');
  }

  /**
   * Send a heartbeat ping.
   * @private
   */
  _sendHeartbeat() {
    if (!this.active) return;

    try {
      this.sendPing();
      logger.trace('Heartbeat sent');

      // Set timeout for pong response
      this.pingTimer = setTimeout(() => {
        this._handleMissedHeartbeat();
      }, this.timeout);
    } catch (error) {
      logger.warn('Failed to send heartbeat', { error: error.message });
      this._handleMissedHeartbeat();
    }
  }

  /**
   * Handle a missed heartbeat.
   * @private
   */
  _handleMissedHeartbeat() {
    this.missedHeartbeats++;

    logger.warn('Missed heartbeat', {
      count: this.missedHeartbeats,
      max: this.maxMissed,
    });

    this.emit('missed-heartbeat', this.missedHeartbeats);

    if (this.missedHeartbeats >= this.maxMissed) {
      logger.error('Connection unhealthy - too many missed heartbeats');
      this.emit('unhealthy');
      this.stop();
    }
  }

  /**
   * Get health status.
   * @returns {object}
   */
  getStatus() {
    return {
      active: this.active,
      missedHeartbeats: this.missedHeartbeats,
      lastHeartbeat: this.lastHeartbeat,
      timeSinceLastHeartbeat: this.lastHeartbeat ? Date.now() - this.lastHeartbeat : null,
    };
  }
}

/**
 * Resilient connection manager.
 */
class ConnectionManager extends EventEmitter {
  /**
   * Create a connection manager.
   * @param {object} options
   */
  constructor(options = {}) {
    super();

    const config = getConfig();

    this.host = options.host || config.client.serverHost;
    this.port = options.port || config.client.serverPort;
    this.maxRetries = options.maxRetries ?? config.client.reconnectAttempts;
    this.autoReconnect = options.autoReconnect !== false; // Default true

    this.socket = null;
    this.state = ConnectionState.DISCONNECTED;

    this.backoff = new BackoffStrategy({
      initialDelay: config.client.reconnectDelay,
      maxDelay: 60000,
      multiplier: 2,
      jitter: true,
    });

    this.circuitBreaker = new CircuitBreaker({
      failureThreshold: 5,
      successThreshold: 2,
      timeout: 60000,
    });

    this.healthMonitor = new HealthMonitor({
      interval: config.server?.keepAliveInterval || 30000,
      timeout: 10000,
      maxMissed: 3,
    });

    this.connectTimeout = options.connectTimeout || 10000;
    this.reconnectTimer = null;
    this.connectTimer = null;

    this._setupHealthMonitor();
  }

  /**
   * Setup health monitor event handlers.
   * @private
   */
  _setupHealthMonitor() {
    this.healthMonitor.on('unhealthy', () => {
      logger.warn('Connection unhealthy, initiating reconnection');
      this._handleUnhealthy();
    });

    this.healthMonitor.on('missed-heartbeat', (count) => {
      this.emit('heartbeat-missed', count);
    });

    this.healthMonitor.on('healthy', () => {
      this.emit('heartbeat', Date.now());
    });
  }

  /**
   * Connect to the server.
   * @returns {Promise<net.Socket>}
   */
  async connect() {
    if (this.state === ConnectionState.CONNECTED) {
      logger.debug('Already connected');
      return this.socket;
    }

    if (this.state === ConnectionState.CONNECTING) {
      logger.debug('Connection already in progress');
      throw new ConnectionError('Connection already in progress');
    }

    // Check circuit breaker
    if (!this.circuitBreaker.allowRequest()) {
      logger.warn('Circuit breaker is OPEN, connection not allowed');
      throw new ConnectionError('Circuit breaker is OPEN', {
        circuitState: this.circuitBreaker.getState(),
      });
    }

    return this._attemptConnection();
  }

  /**
   * Attempt a single connection.
   * @returns {Promise<net.Socket>}
   * @private
   */
  async _attemptConnection() {
    this.state = ConnectionState.CONNECTING;
    this.emit('connecting', { host: this.host, port: this.port });

    logger.info('Connecting to server', {
      host: this.host,
      port: this.port,
      attempt: this.backoff.getAttempt() + 1,
    });

    try {
      const socket = await this._createConnection();

      this.socket = socket;
      this.state = ConnectionState.CONNECTED;
      this.backoff.reset();
      this.circuitBreaker.recordSuccess();

      logger.info('Connected successfully', {
        host: this.host,
        port: this.port,
      });

      metrics.recordConnection();
      this.emit('connected', socket);

      // Start health monitoring
      this.healthMonitor.start(() => this._sendPing());

      // Setup socket handlers
      this._setupSocketHandlers(socket);

      return socket;
    } catch (error) {
      this.state = ConnectionState.DISCONNECTED;
      this.circuitBreaker.recordFailure();

      logger.error('Connection failed', {
        error: error.message,
        attempt: this.backoff.getAttempt(),
      });

      metrics.recordError('connection_failed');
      this.emit('error', error);

      throw error;
    }
  }

  /**
   * Create a TCP connection with timeout.
   * @returns {Promise<net.Socket>}
   * @private
   */
  _createConnection() {
    return new Promise((resolve, reject) => {
      const socket = new net.Socket();
      let resolved = false;

      // Connection timeout
      const timeoutId = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          socket.destroy();
          reject(
            new TimeoutError('Connection timeout', {
              host: this.host,
              port: this.port,
              timeout: this.connectTimeout,
            })
          );
        }
      }, this.connectTimeout);

      socket.connect(this.port, this.host, () => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timeoutId);
          resolve(socket);
        }
      });

      socket.on('error', (err) => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timeoutId);
          reject(
            new ConnectionError(err.message, {
              code: err.code,
              host: this.host,
              port: this.port,
            })
          );
        }
      });
    });
  }

  /**
   * Setup socket event handlers.
   * @param {net.Socket} socket
   * @private
   */
  _setupSocketHandlers(socket) {
    socket.on('close', () => {
      logger.info('Socket closed');
      this.healthMonitor.stop();
      this._handleDisconnect();
    });

    socket.on('error', (err) => {
      logger.error('Socket error', { error: err.message, code: err.code });
      metrics.recordError('socket_error');
      this.emit('socket-error', err);
    });

    socket.on('end', () => {
      logger.info('Socket ended');
      this.healthMonitor.stop();
    });
  }

  /**
   * Handle disconnection.
   * @private
   */
  _handleDisconnect() {
    const wasConnected = this.state === ConnectionState.CONNECTED;

    this.state = ConnectionState.DISCONNECTED;
    this.socket = null;

    metrics.recordDisconnection();
    this.emit('disconnected');

    if (wasConnected && this.autoReconnect) {
      this._scheduleReconnect();
    }
  }

  /**
   * Handle unhealthy connection.
   * @private
   */
  _handleUnhealthy() {
    if (this.socket) {
      this.socket.destroy();
    }
  }

  /**
   * Schedule a reconnection attempt.
   * @private
   */
  _scheduleReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    const attempt = this.backoff.getAttempt();

    if (this.maxRetries >= 0 && attempt >= this.maxRetries) {
      logger.error('Max reconnection attempts reached', {
        attempts: attempt,
        max: this.maxRetries,
      });
      this.state = ConnectionState.FAILED;
      this.emit('failed', new ConnectionError('Max reconnection attempts reached'));
      return;
    }

    const delay = this.backoff.next();

    logger.info('Scheduling reconnection', {
      delay,
      attempt: attempt + 1,
      max: this.maxRetries >= 0 ? this.maxRetries : 'unlimited',
    });

    this.state = ConnectionState.RECONNECTING;
    this.emit('reconnecting', { delay, attempt: attempt + 1 });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this._attemptConnection().catch((err) => {
        logger.warn('Reconnection attempt failed', { error: err.message });
        this._scheduleReconnect();
      });
    }, delay);
  }

  /**
   * Send a ping message (implemented by caller).
   * @private
   */
  _sendPing() {
    if (this.socket && this.state === ConnectionState.CONNECTED) {
      this.emit('send-ping');
    }
  }

  /**
   * Notify of received pong.
   */
  receivedPong() {
    this.healthMonitor.recordPong();
  }

  /**
   * Disconnect and optionally disable auto-reconnect.
   * @param {boolean} permanent - If true, disable auto-reconnect
   */
  disconnect(permanent = false) {
    logger.info('Disconnecting', { permanent });

    if (permanent) {
      this.autoReconnect = false;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.healthMonitor.stop();

    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }

    this.state = permanent ? ConnectionState.CLOSED : ConnectionState.DISCONNECTED;
    this.emit('disconnected');
  }

  /**
   * Get current connection state.
   * @returns {string}
   */
  getState() {
    return this.state;
  }

  /**
   * Check if connected.
   * @returns {boolean}
   */
  isConnected() {
    return this.state === ConnectionState.CONNECTED && this.socket && !this.socket.destroyed;
  }

  /**
   * Get connection statistics.
   * @returns {object}
   */
  getStats() {
    return {
      state: this.state,
      connected: this.isConnected(),
      attempt: this.backoff.getAttempt(),
      circuitBreaker: this.circuitBreaker.getState(),
      health: this.healthMonitor.getStatus(),
    };
  }

  /**
   * Reset connection manager state.
   */
  reset() {
    this.disconnect(true);
    this.backoff.reset();
    this.circuitBreaker.reset();
    this.autoReconnect = true;
    this.state = ConnectionState.DISCONNECTED;
  }
}

module.exports = {
  ConnectionManager,
  ConnectionState,
  CircuitState,
  BackoffStrategy,
  CircuitBreaker,
  HealthMonitor,
};
