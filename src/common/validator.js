// Comprehensive input validation and sanitization for security hardening.
// Prevents injection attacks, buffer overflows, and malformed data.

const { getConfig } = require('./config');

/**
 * Validation error class.
 */
class ValidationError extends Error {
  constructor(message, field, code) {
    super(message);
    this.name = 'ValidationError';
    this.field = field;
    this.code = code;
  }
}

/**
 * Validator class providing comprehensive input validation.
 */
class Validator {
  constructor() {
    this.config = getConfig().security;
  }

  /**
   * Validate session code format and content.
   * @param {string} code
   * @throws {ValidationError}
   */
  validateSessionCode(code) {
    if (typeof code !== 'string') {
      throw new ValidationError('Session code must be a string', 'sessionCode', 'INVALID_TYPE');
    }

    const normalized = code.trim().toUpperCase();

    if (normalized.length === 0) {
      throw new ValidationError('Session code cannot be empty', 'sessionCode', 'EMPTY_CODE');
    }

    if (normalized.length > 32) {
      throw new ValidationError('Session code too long', 'sessionCode', 'CODE_TOO_LONG');
    }

    // Allow only alphanumeric and hyphens
    if (!/^[A-Z0-9-]+$/.test(normalized)) {
      throw new ValidationError(
        'Session code contains invalid characters',
        'sessionCode',
        'INVALID_CHARACTERS'
      );
    }

    return normalized;
  }

  /**
   * Validate client message size.
   * @param {Buffer|string} data
   * @throws {ValidationError}
   */
  validateMessageSize(data) {
    const size = Buffer.byteLength(data);
    if (size > this.config.maxMessageSize) {
      throw new ValidationError(
        `Message size ${size} exceeds maximum ${this.config.maxMessageSize}`,
        'message',
        'MESSAGE_TOO_LARGE'
      );
    }
  }

  /**
   * Validate and sanitize message payload.
   * @param {string} message
   * @returns {string}
   * @throws {ValidationError}
   */
  validateChatMessage(message) {
    if (typeof message !== 'string') {
      throw new ValidationError('Message must be a string', 'message', 'INVALID_TYPE');
    }

    if (message.length === 0) {
      throw new ValidationError('Message cannot be empty', 'message', 'EMPTY_MESSAGE');
    }

    // Check message size in bytes (UTF-8 can be multi-byte)
    this.validateMessageSize(message);

    // Sanitize: remove null bytes and other control characters
    const sanitized = message.replace(/\x00/g, '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

    return sanitized;
  }

  /**
   * Validate protocol message structure.
   * @param {object} msg
   * @throws {ValidationError}
   */
  validateProtocolMessage(msg) {
    if (!msg || typeof msg !== 'object') {
      throw new ValidationError('Message must be an object', 'message', 'INVALID_TYPE');
    }

    if (!msg.type || typeof msg.type !== 'string') {
      throw new ValidationError('Message type is required', 'type', 'MISSING_TYPE');
    }

    // Validate message type is from allowed set
    const validTypes = [
      'CREATE_SESSION_REQUEST',
      'CREATE_SESSION_RESPONSE',
      'JOIN_SESSION_REQUEST',
      'JOIN_SESSION_RESULT',
      'PEER_JOINED_NOTIFICATION',
      'KEY_EXCHANGE_MESSAGE',
      'KEY_EXCHANGE_FORWARD',
      'CHAT_MESSAGE',
      'CHAT_MESSAGE_FORWARD',
      'SESSION_CLOSED_NOTIFICATION',
      'ERROR_MESSAGE',
      'PING',
      'PONG',
    ];

    if (!validTypes.includes(msg.type)) {
      throw new ValidationError(
        `Invalid message type: ${msg.type}`,
        'type',
        'INVALID_MESSAGE_TYPE'
      );
    }
  }

  /**
   * Validate client ID format.
   * @param {string} id
   * @throws {ValidationError}
   */
  validateClientId(id) {
    if (typeof id !== 'string') {
      throw new ValidationError('Client ID must be a string', 'clientId', 'INVALID_TYPE');
    }

    if (!/^[a-f0-9]{16,32}$/.test(id)) {
      throw new ValidationError('Client ID has invalid format', 'clientId', 'INVALID_FORMAT');
    }
  }

  /**
   * Validate session ID format.
   * @param {string} id
   * @throws {ValidationError}
   */
  validateSessionId(id) {
    if (typeof id !== 'string') {
      throw new ValidationError('Session ID must be a string', 'sessionId', 'INVALID_TYPE');
    }

    if (!/^[a-f0-9]{16,48}$/.test(id)) {
      throw new ValidationError('Session ID has invalid format', 'sessionId', 'INVALID_FORMAT');
    }
  }

  /**
   * Validate base64-encoded data (public keys, nonces, etc).
   * @param {string} data
   * @param {string} field
   * @param {number} minLength
   * @param {number} maxLength
   * @throws {ValidationError}
   */
  validateBase64(data, field, minLength = 16, maxLength = 1024) {
    if (typeof data !== 'string') {
      throw new ValidationError(`${field} must be a string`, field, 'INVALID_TYPE');
    }

    if (data.length < minLength || data.length > maxLength) {
      throw new ValidationError(`${field} length out of bounds`, field, 'INVALID_LENGTH');
    }

    // Validate base64 format
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) {
      throw new ValidationError(`${field} is not valid base64`, field, 'INVALID_BASE64');
    }

    try {
      Buffer.from(data, 'base64');
    } catch (err) {
      throw new ValidationError(`${field} cannot be decoded`, field, 'DECODE_ERROR');
    }
  }

  /**
   * Validate hostname.
   * @param {string} host
   * @throws {ValidationError}
   */
  validateHost(host) {
    if (typeof host !== 'string') {
      throw new ValidationError('Host must be a string', 'host', 'INVALID_TYPE');
    }

    // Allow IP addresses or hostnames
    const ipv4Pattern = /^(\d{1,3}\.){3}\d{1,3}$/;
    const hostnamePattern =
      /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

    if (!ipv4Pattern.test(host) && !hostnamePattern.test(host)) {
      throw new ValidationError('Invalid host format', 'host', 'INVALID_FORMAT');
    }

    if (host.length > 253) {
      throw new ValidationError('Host name too long', 'host', 'TOO_LONG');
    }
  }

  /**
   * Validate port number.
   * @param {number} port
   * @throws {ValidationError}
   */
  validatePort(port) {
    if (!Number.isInteger(port)) {
      throw new ValidationError('Port must be an integer', 'port', 'INVALID_TYPE');
    }

    if (port < 1 || port > 65535) {
      throw new ValidationError('Port out of valid range (1-65535)', 'port', 'OUT_OF_RANGE');
    }
  }

  /**
   * Validate timestamp for replay protection.
   * @param {number} timestamp
   * @param {number} maxAgeMs - Maximum age in milliseconds
   * @throws {ValidationError}
   */
  validateTimestamp(timestamp, maxAgeMs = 300000) {
    if (!Number.isInteger(timestamp)) {
      throw new ValidationError('Timestamp must be an integer', 'timestamp', 'INVALID_TYPE');
    }

    const now = Date.now();
    const age = now - timestamp;

    if (age < 0) {
      throw new ValidationError('Timestamp is in the future', 'timestamp', 'FUTURE_TIMESTAMP');
    }

    if (age > maxAgeMs) {
      throw new ValidationError('Timestamp is too old', 'timestamp', 'EXPIRED_TIMESTAMP');
    }
  }

  /**
   * Sanitize string for logging (remove control characters, limit length).
   * @param {string} str
   * @param {number} maxLength
   * @returns {string}
   */
  sanitizeForLog(str, maxLength = 100) {
    if (typeof str !== 'string') {
      return String(str);
    }

    // Remove control characters
    let sanitized = str.replace(/[\x00-\x1F\x7F]/g, '');

    // Truncate if too long
    if (sanitized.length > maxLength) {
      sanitized = sanitized.slice(0, maxLength) + '...';
    }

    return sanitized;
  }

  /**
   * Check if value is a valid JSON object.
   * @param {any} value
   * @returns {boolean}
   */
  isValidJSON(value) {
    try {
      JSON.stringify(value);
      return true;
    } catch {
      return false;
    }
  }
}

// Singleton instance
let instance = null;

/**
 * Get the singleton validator instance.
 * @returns {Validator}
 */
function getValidator() {
  if (!instance) {
    instance = new Validator();
  }
  return instance;
}

module.exports = {
  Validator,
  ValidationError,
  getValidator,
};
