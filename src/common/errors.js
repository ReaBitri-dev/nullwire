// Comprehensive error handling with custom error classes and error codes.
// Provides structured error handling for better debugging and monitoring.

/**
 * Base error class for Nullwire errors.
 */
class NullwireError extends Error {
  constructor(message, code, statusCode = 500, details = {}) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.timestamp = new Date().toISOString();
    Error.captureStackTrace(this, this.constructor);
  }

  /**
   * Convert error to JSON for logging/transmission.
   * @returns {object}
   */
  toJSON() {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      statusCode: this.statusCode,
      details: this.details,
      timestamp: this.timestamp,
    };
  }

  /**
   * Get user-safe error message (without sensitive details).
   * @returns {string}
   */
  getUserMessage() {
    return this.message;
  }
}

/**
 * Connection-related errors.
 */
class ConnectionError extends NullwireError {
  constructor(message, details = {}) {
    super(message, 'CONNECTION_ERROR', 503, details);
  }
}

/**
 * Authentication/authorization errors.
 */
class AuthenticationError extends NullwireError {
  constructor(message, details = {}) {
    super(message, 'AUTHENTICATION_ERROR', 401, details);
  }
}

/**
 * Session-related errors.
 */
class SessionError extends NullwireError {
  constructor(message, code, details = {}) {
    super(message, code, 400, details);
  }
}

/**
 * Cryptographic operation errors.
 */
class CryptoError extends NullwireError {
  constructor(message, details = {}) {
    super(message, 'CRYPTO_ERROR', 500, details);
  }

  getUserMessage() {
    return 'A cryptographic operation failed. Please try again.';
  }
}

/**
 * Validation errors.
 */
class ValidationError extends NullwireError {
  constructor(message, field, details = {}) {
    super(message, 'VALIDATION_ERROR', 400, { field, ...details });
    this.field = field;
  }
}

/**
 * Rate limiting errors.
 */
class RateLimitError extends NullwireError {
  constructor(message = 'Rate limit exceeded', details = {}) {
    super(message, 'RATE_LIMIT_EXCEEDED', 429, details);
  }

  getUserMessage() {
    return 'Too many requests. Please wait and try again.';
  }
}

/**
 * Protocol errors.
 */
class ProtocolError extends NullwireError {
  constructor(message, details = {}) {
    super(message, 'PROTOCOL_ERROR', 400, details);
  }
}

/**
 * Timeout errors.
 */
class TimeoutError extends NullwireError {
  constructor(message = 'Operation timed out', details = {}) {
    super(message, 'TIMEOUT', 408, details);
  }
}

/**
 * Configuration errors.
 */
class ConfigError extends NullwireError {
  constructor(message, details = {}) {
    super(message, 'CONFIG_ERROR', 500, details);
  }
}

/**
 * Resource not found errors.
 */
class NotFoundError extends NullwireError {
  constructor(resource, details = {}) {
    super(`${resource} not found`, 'NOT_FOUND', 404, details);
  }
}

/**
 * Resource already exists errors.
 */
class ConflictError extends NullwireError {
  constructor(message, details = {}) {
    super(message, 'CONFLICT', 409, details);
  }
}

/**
 * Error handler utility.
 */
class ErrorHandler {
  /**
   * Handle an error and convert to appropriate format.
   * @param {Error} error
   * @param {object} logger
   * @returns {object}
   */
  static handle(error, logger) {
    if (error instanceof NullwireError) {
      logger.warn(error.message, {
        code: error.code,
        details: error.details,
      });
      return error.toJSON();
    }

    // Unknown error - log full details
    logger.error('Unhandled error', {
      error: error.message,
      stack: error.stack,
    });

    return {
      name: 'InternalError',
      message: 'An internal error occurred',
      code: 'INTERNAL_ERROR',
      statusCode: 500,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Create an error response message for the protocol.
   * @param {Error} error
   * @returns {object}
   */
  static toProtocolError(error) {
    if (error instanceof NullwireError) {
      return {
        type: 'ERROR_MESSAGE',
        code: error.code,
        message: error.getUserMessage(),
        timestamp: error.timestamp,
      };
    }

    return {
      type: 'ERROR_MESSAGE',
      code: 'INTERNAL_ERROR',
      message: 'An error occurred',
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Check if error is retryable.
   * @param {Error} error
   * @returns {boolean}
   */
  static isRetryable(error) {
    if (!(error instanceof NullwireError)) {
      return false;
    }

    const retryableCodes = ['CONNECTION_ERROR', 'TIMEOUT', 'RATE_LIMIT_EXCEEDED'];

    return retryableCodes.includes(error.code);
  }

  /**
   * Check if error should terminate connection.
   * @param {Error} error
   * @returns {boolean}
   */
  static shouldTerminate(error) {
    if (!(error instanceof NullwireError)) {
      return true;
    }

    const terminalCodes = ['AUTHENTICATION_ERROR', 'PROTOCOL_ERROR', 'CRYPTO_ERROR'];

    return terminalCodes.includes(error.code);
  }
}

module.exports = {
  NullwireError,
  ConnectionError,
  AuthenticationError,
  SessionError,
  CryptoError,
  ValidationError,
  RateLimitError,
  ProtocolError,
  TimeoutError,
  ConfigError,
  NotFoundError,
  ConflictError,
  ErrorHandler,
};
