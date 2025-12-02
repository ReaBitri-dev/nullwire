// Rate limiting and DoS protection using token bucket algorithm.
// Provides multiple tiers of rate limiting for comprehensive protection.

const { getConfig } = require('../common/config');
const { getLogger } = require('../common/logger-enhanced');

const logger = getLogger('rate-limiter');

/**
 * Token bucket for rate limiting.
 */
class TokenBucket {
  /**
   * Create a token bucket.
   * @param {number} capacity - Maximum tokens
   * @param {number} refillRate - Tokens added per second
   */
  constructor(capacity, refillRate) {
    this.capacity = capacity;
    this.refillRate = refillRate;
    this.tokens = capacity;
    this.lastRefill = Date.now();
  }

  /**
   * Refill tokens based on time elapsed.
   * @private
   */
  _refill() {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000; // seconds
    const tokensToAdd = elapsed * this.refillRate;

    this.tokens = Math.min(this.capacity, this.tokens + tokensToAdd);
    this.lastRefill = now;
  }

  /**
   * Attempt to consume tokens.
   * @param {number} count - Number of tokens to consume
   * @returns {boolean} True if tokens were consumed
   */
  consume(count = 1) {
    this._refill();

    if (this.tokens >= count) {
      this.tokens -= count;
      return true;
    }

    return false;
  }

  /**
   * Get current token count.
   * @returns {number}
   */
  getTokens() {
    this._refill();
    return this.tokens;
  }

  /**
   * Reset bucket to full capacity.
   */
  reset() {
    this.tokens = this.capacity;
    this.lastRefill = Date.now();
  }
}

/**
 * Sliding window rate limiter for more accurate rate limiting.
 */
class SlidingWindowLimiter {
  /**
   * Create a sliding window limiter.
   * @param {number} windowMs - Window size in milliseconds
   * @param {number} maxRequests - Maximum requests per window
   */
  constructor(windowMs, maxRequests) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.requests = [];
  }

  /**
   * Clean up old requests outside the window.
   * @private
   */
  _cleanup() {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    this.requests = this.requests.filter((time) => time > cutoff);
  }

  /**
   * Check if request is allowed.
   * @returns {boolean}
   */
  isAllowed() {
    this._cleanup();
    return this.requests.length < this.maxRequests;
  }

  /**
   * Record a request.
   * @returns {boolean} True if request was allowed
   */
  record() {
    this._cleanup();

    if (this.requests.length < this.maxRequests) {
      this.requests.push(Date.now());
      return true;
    }

    return false;
  }

  /**
   * Get current request count in window.
   * @returns {number}
   */
  getCount() {
    this._cleanup();
    return this.requests.length;
  }

  /**
   * Reset the limiter.
   */
  reset() {
    this.requests = [];
  }
}

/**
 * Comprehensive rate limiter with multiple strategies.
 */
class RateLimiter {
  constructor() {
    this.config = getConfig().security;

    // Per-client rate limiters
    this.clientLimiters = new Map();

    // Global rate limiter
    this.globalLimiter = new TokenBucket(
      this.config.rateLimitMax * 10,
      this.config.rateLimitMax / (this.config.rateLimitWindow / 1000)
    );

    // Banned clients (temporary)
    this.bannedClients = new Map();

    // Per-IP connection tracking
    this.ipConnections = new Map();

    // Cleanup interval
    this.cleanupInterval = setInterval(() => this._cleanup(), 60000);
  }

  /**
   * Get or create a rate limiter for a client.
   * @param {string} clientId
   * @returns {object}
   * @private
   */
  _getClientLimiter(clientId) {
    if (!this.clientLimiters.has(clientId)) {
      this.clientLimiters.set(clientId, {
        message: new SlidingWindowLimiter(this.config.rateLimitWindow, this.config.rateLimitMax),
        connection: new TokenBucket(10, 0.1), // 1 every 10 seconds
        keyExchange: new TokenBucket(5, 0.05), // Limited key exchanges
        sessionCreate: new TokenBucket(3, 0.01), // Very limited session creation
        lastActivity: Date.now(),
        violations: 0,
      });
    }

    return this.clientLimiters.get(clientId);
  }

  /**
   * Check if a client is currently banned.
   * @param {string} clientId
   * @returns {boolean}
   */
  isBanned(clientId) {
    const banExpiry = this.bannedClients.get(clientId);
    if (!banExpiry) return false;

    if (Date.now() > banExpiry) {
      this.bannedClients.delete(clientId);
      return false;
    }

    return true;
  }

  /**
   * Ban a client temporarily.
   * @param {string} clientId
   * @param {number} durationMs - Ban duration in milliseconds
   */
  ban(clientId, durationMs = 300000) {
    const expiry = Date.now() + durationMs;
    this.bannedClients.set(clientId, expiry);

    logger.security('Client banned', {
      clientId,
      durationMs,
      expiry: new Date(expiry).toISOString(),
    });
  }

  /**
   * Unban a client.
   * @param {string} clientId
   */
  unban(clientId) {
    this.bannedClients.delete(clientId);
    logger.info('Client unbanned', { clientId });
  }

  /**
   * Check if a message is allowed for a client.
   * @param {string} clientId
   * @param {string} messageType
   * @returns {{allowed: boolean, reason?: string}}
   */
  checkMessage(clientId, messageType) {
    // Check if banned
    if (this.isBanned(clientId)) {
      return { allowed: false, reason: 'Client is banned' };
    }

    // Check global rate limit
    if (!this.globalLimiter.consume(1)) {
      logger.warn('Global rate limit exceeded', { clientId });
      return { allowed: false, reason: 'Global rate limit exceeded' };
    }

    const limiter = this._getClientLimiter(clientId);
    limiter.lastActivity = Date.now();

    // Check message-specific rate limits
    let specificLimit = null;

    switch (messageType) {
      case 'CREATE_SESSION_REQUEST':
        specificLimit = limiter.sessionCreate;
        break;
      case 'KEY_EXCHANGE_MESSAGE':
        specificLimit = limiter.keyExchange;
        break;
      case 'CHAT_MESSAGE':
      case 'JOIN_SESSION_REQUEST':
        specificLimit = limiter.message;
        break;
    }

    // Check specific limit if applicable
    if (specificLimit && !specificLimit.consume(1)) {
      limiter.violations++;

      logger.warn('Client rate limit exceeded', {
        clientId,
        messageType,
        violations: limiter.violations,
      });

      // Auto-ban on excessive violations
      if (limiter.violations >= 10) {
        this.ban(clientId, 600000); // 10 minutes
        return {
          allowed: false,
          reason: 'Too many violations - temporarily banned',
        };
      }

      return { allowed: false, reason: 'Rate limit exceeded' };
    }

    // Check general message rate limit
    if (!limiter.message.record()) {
      limiter.violations++;

      logger.warn('Client message rate limit exceeded', {
        clientId,
        violations: limiter.violations,
      });

      if (limiter.violations >= 10) {
        this.ban(clientId);
        return {
          allowed: false,
          reason: 'Too many violations - temporarily banned',
        };
      }

      return { allowed: false, reason: 'Message rate limit exceeded' };
    }

    return { allowed: true };
  }

  /**
   * Check if a new connection is allowed from an IP.
   * @param {string} ip
   * @returns {{allowed: boolean, reason?: string}}
   */
  checkConnection(ip) {
    if (!this.ipConnections.has(ip)) {
      this.ipConnections.set(ip, {
        count: 0,
        firstSeen: Date.now(),
        limiter: new TokenBucket(20, 0.5), // 1 every 2 seconds
      });
    }

    const ipData = this.ipConnections.get(ip);

    // Check connection rate
    if (!ipData.limiter.consume(1)) {
      logger.security('Connection rate limit exceeded', { ip });
      return { allowed: false, reason: 'Connection rate limit exceeded' };
    }

    // Check maximum concurrent connections per IP
    if (ipData.count >= 10) {
      logger.security('Maximum connections per IP exceeded', {
        ip,
        count: ipData.count,
      });
      return {
        allowed: false,
        reason: 'Maximum connections per IP exceeded',
      };
    }

    ipData.count++;
    return { allowed: true };
  }

  /**
   * Record a disconnection for an IP.
   * @param {string} ip
   */
  recordDisconnection(ip) {
    const ipData = this.ipConnections.get(ip);
    if (ipData) {
      ipData.count = Math.max(0, ipData.count - 1);
    }
  }

  /**
   * Get statistics for a client.
   * @param {string} clientId
   * @returns {object|null}
   */
  getClientStats(clientId) {
    const limiter = this.clientLimiters.get(clientId);
    if (!limiter) return null;

    return {
      messageCount: limiter.message.getCount(),
      violations: limiter.violations,
      lastActivity: limiter.lastActivity,
      isBanned: this.isBanned(clientId),
    };
  }

  /**
   * Get global statistics.
   * @returns {object}
   */
  getGlobalStats() {
    return {
      totalClients: this.clientLimiters.size,
      bannedClients: this.bannedClients.size,
      globalTokens: this.globalLimiter.getTokens(),
      activeIPs: this.ipConnections.size,
    };
  }

  /**
   * Cleanup inactive clients and expired bans.
   * @private
   */
  _cleanup() {
    const now = Date.now();
    const inactivityThreshold = 300000; // 5 minutes

    // Remove inactive clients
    for (const [clientId, limiter] of this.clientLimiters.entries()) {
      if (now - limiter.lastActivity > inactivityThreshold) {
        this.clientLimiters.delete(clientId);
      }
    }

    // Remove expired bans
    for (const [clientId, expiry] of this.bannedClients.entries()) {
      if (now > expiry) {
        this.bannedClients.delete(clientId);
      }
    }

    // Remove inactive IPs
    for (const [ip, data] of this.ipConnections.entries()) {
      if (data.count === 0 && now - data.firstSeen > inactivityThreshold) {
        this.ipConnections.delete(ip);
      }
    }

    logger.debug('Rate limiter cleanup completed', {
      activeClients: this.clientLimiters.size,
      bannedClients: this.bannedClients.size,
      activeIPs: this.ipConnections.size,
    });
  }

  /**
   * Reset all rate limiters (for testing).
   */
  reset() {
    this.clientLimiters.clear();
    this.bannedClients.clear();
    this.ipConnections.clear();
    this.globalLimiter.reset();
  }

  /**
   * Stop the rate limiter and cleanup.
   */
  stop() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }
}

// Singleton instance
let instance = null;

/**
 * Get the singleton rate limiter instance.
 * @returns {RateLimiter}
 */
function getRateLimiter() {
  if (!instance) {
    instance = new RateLimiter();
  }
  return instance;
}

module.exports = {
  RateLimiter,
  TokenBucket,
  SlidingWindowLimiter,
  getRateLimiter,
};
