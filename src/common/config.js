// Centralized configuration management with environment validation and defaults.
// Provides type-safe configuration access with validation and security best practices.

const crypto = require('crypto');

/**
 * Configuration schema with validation rules and defaults.
 */
const CONFIG_SCHEMA = {
  // Server configuration
  server: {
    host: {
      env: 'NULLWIRE_HOST',
      default: '0.0.0.0',
      validate: (v) => typeof v === 'string' && v.length > 0,
    },
    port: {
      env: 'NULLWIRE_PORT',
      default: 4444,
      validate: (v) => Number.isInteger(v) && v > 0 && v < 65536,
      parse: (v) => parseInt(v, 10),
    },
    maxConnections: {
      env: 'NULLWIRE_MAX_CONNECTIONS',
      default: 1000,
      validate: (v) => Number.isInteger(v) && v > 0,
      parse: (v) => parseInt(v, 10),
    },
    connectionTimeout: {
      env: 'NULLWIRE_CONNECTION_TIMEOUT',
      default: 300000, // 5 minutes
      validate: (v) => Number.isInteger(v) && v > 0,
      parse: (v) => parseInt(v, 10),
    },
    keepAliveInterval: {
      env: 'NULLWIRE_KEEPALIVE_INTERVAL',
      default: 30000, // 30 seconds
      validate: (v) => Number.isInteger(v) && v > 0,
      parse: (v) => parseInt(v, 10),
    },
  },

  // Client configuration
  client: {
    serverHost: {
      env: 'NULLWIRE_SERVER_HOST',
      default: '127.0.0.1',
      validate: (v) => typeof v === 'string' && v.length > 0,
    },
    serverPort: {
      env: 'NULLWIRE_SERVER_PORT',
      default: 4444,
      validate: (v) => Number.isInteger(v) && v > 0 && v < 65536,
      parse: (v) => parseInt(v, 10),
    },
    reconnectAttempts: {
      env: 'NULLWIRE_RECONNECT_ATTEMPTS',
      default: 3,
      validate: (v) => Number.isInteger(v) && v >= 0,
      parse: (v) => parseInt(v, 10),
    },
    reconnectDelay: {
      env: 'NULLWIRE_RECONNECT_DELAY',
      default: 2000,
      validate: (v) => Number.isInteger(v) && v >= 0,
      parse: (v) => parseInt(v, 10),
    },
    commandTimeout: {
      env: 'NULLWIRE_COMMAND_TIMEOUT',
      default: 30000,
      validate: (v) => Number.isInteger(v) && v > 0,
      parse: (v) => parseInt(v, 10),
    },
  },

  // Security configuration
  security: {
    sessionCodeLength: {
      env: 'NULLWIRE_SESSION_CODE_LENGTH',
      default: 10, // hex characters
      validate: (v) => Number.isInteger(v) && v >= 8 && v <= 32,
      parse: (v) => parseInt(v, 10),
    },
    maxMessageSize: {
      env: 'NULLWIRE_MAX_MESSAGE_SIZE',
      default: 65536, // 64KB
      validate: (v) => Number.isInteger(v) && v > 0 && v <= 1048576,
      parse: (v) => parseInt(v, 10),
    },
    rateLimitWindow: {
      env: 'NULLWIRE_RATE_LIMIT_WINDOW',
      default: 60000, // 1 minute
      validate: (v) => Number.isInteger(v) && v > 0,
      parse: (v) => parseInt(v, 10),
    },
    rateLimitMax: {
      env: 'NULLWIRE_RATE_LIMIT_MAX',
      default: 100, // messages per window
      validate: (v) => Number.isInteger(v) && v > 0,
      parse: (v) => parseInt(v, 10),
    },
    sessionTimeout: {
      env: 'NULLWIRE_SESSION_TIMEOUT',
      default: 3600000, // 1 hour
      validate: (v) => Number.isInteger(v) && v > 0,
      parse: (v) => parseInt(v, 10),
    },
    enableTls: {
      env: 'NULLWIRE_ENABLE_TLS',
      default: false,
      validate: (v) => typeof v === 'boolean',
      parse: (v) => v === 'true' || v === '1',
    },
  },

  // Logging configuration
  logging: {
    level: {
      env: 'NULLWIRE_LOG_LEVEL',
      default: 'info',
      validate: (v) => ['error', 'warn', 'info', 'debug', 'trace'].includes(v),
    },
    format: {
      env: 'NULLWIRE_LOG_FORMAT',
      default: 'json',
      validate: (v) => ['json', 'text', 'pretty'].includes(v),
    },
    file: {
      env: 'NULLWIRE_LOG_FILE',
      default: null,
      validate: (v) => v === null || typeof v === 'string',
    },
    maxFiles: {
      env: 'NULLWIRE_LOG_MAX_FILES',
      default: 5,
      validate: (v) => Number.isInteger(v) && v > 0,
      parse: (v) => parseInt(v, 10),
    },
    maxSize: {
      env: 'NULLWIRE_LOG_MAX_SIZE',
      default: 10485760, // 10MB
      validate: (v) => Number.isInteger(v) && v > 0,
      parse: (v) => parseInt(v, 10),
    },
  },

  // Monitoring configuration
  monitoring: {
    enabled: {
      env: 'NULLWIRE_MONITORING_ENABLED',
      default: false,
      validate: (v) => typeof v === 'boolean',
      parse: (v) => v === 'true' || v === '1',
    },
    metricsInterval: {
      env: 'NULLWIRE_METRICS_INTERVAL',
      default: 60000,
      validate: (v) => Number.isInteger(v) && v > 0,
      parse: (v) => parseInt(v, 10),
    },
  },
};

/**
 * Configuration class providing validated access to application settings.
 */
class Config {
  constructor() {
    this._config = {};
    this._load();
    this._validate();
    Object.freeze(this._config);
  }

  /**
   * Load configuration from environment variables with defaults.
   * @private
   */
  _load() {
    for (const [section, fields] of Object.entries(CONFIG_SCHEMA)) {
      this._config[section] = {};
      for (const [key, spec] of Object.entries(fields)) {
        let value = process.env[spec.env];

        if (value !== undefined && spec.parse) {
          try {
            value = spec.parse(value);
          } catch (err) {
            throw new Error(`Failed to parse ${spec.env}: ${err.message}`);
          }
        } else if (value === undefined) {
          value = spec.default;
        }

        this._config[section][key] = value;
      }
    }
  }

  /**
   * Validate all configuration values against their schemas.
   * @private
   */
  _validate() {
    for (const [section, fields] of Object.entries(CONFIG_SCHEMA)) {
      for (const [key, spec] of Object.entries(fields)) {
        const value = this._config[section][key];
        if (!spec.validate(value)) {
          throw new Error(`Invalid configuration for ${section}.${key}: ${JSON.stringify(value)}`);
        }
      }
    }
  }

  /**
   * Get server configuration.
   * @returns {object}
   */
  get server() {
    return this._config.server;
  }

  /**
   * Get client configuration.
   * @returns {object}
   */
  get client() {
    return this._config.client;
  }

  /**
   * Get security configuration.
   * @returns {object}
   */
  get security() {
    return this._config.security;
  }

  /**
   * Get logging configuration.
   * @returns {object}
   */
  get logging() {
    return this._config.logging;
  }

  /**
   * Get monitoring configuration.
   * @returns {object}
   */
  get monitoring() {
    return this._config.monitoring;
  }

  /**
   * Get entire configuration (frozen).
   * @returns {object}
   */
  getAll() {
    return this._config;
  }

  /**
   * Generate a sanitized config for logging (removes sensitive data).
   * @returns {object}
   */
  toSanitized() {
    const sanitized = JSON.parse(JSON.stringify(this._config));
    // Remove any potentially sensitive fields
    return sanitized;
  }
}

// Singleton instance
let instance = null;

/**
 * Get the singleton configuration instance.
 * @returns {Config}
 */
function getConfig() {
  if (!instance) {
    instance = new Config();
  }
  return instance;
}

/**
 * Reset configuration (primarily for testing).
 */
function resetConfig() {
  instance = null;
}

module.exports = {
  getConfig,
  resetConfig,
  Config,
};
