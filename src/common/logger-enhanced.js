// Enhanced logging system with structured logging, log levels, and rotating files.
// Provides enterprise-grade logging with proper context, correlation IDs, and security.

const util = require('util');
const fs = require('fs');
const path = require('path');
const { getConfig } = require('./config');

/**
 * Log levels in order of severity.
 */
const LOG_LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
  trace: 4,
};

/**
 * ANSI color codes for terminal output.
 */
const COLORS = {
  error: '\x1b[31m', // red
  warn: '\x1b[33m', // yellow
  info: '\x1b[36m', // cyan
  debug: '\x1b[35m', // magenta
  trace: '\x1b[90m', // gray
  reset: '\x1b[0m',
};

/**
 * Enhanced logger with structured logging capabilities.
 */
class Logger {
  constructor(options = {}) {
    this.config = getConfig().logging;
    this.component = options.component || 'app';
    this.logLevel = LOG_LEVELS[this.config.level] ?? LOG_LEVELS.info;
    this.format = this.config.format || 'json';
    this.fileStream = null;
    this.currentLogFile = null;
    this.currentLogSize = 0;
    this.correlationId = null;

    if (this.config.file) {
      this._initializeFileLogging();
    }
  }

  /**
   * Initialize file-based logging with rotation.
   * @private
   */
  _initializeFileLogging() {
    try {
      const logDir = path.dirname(this.config.file);
      if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
      }
      this._openLogFile();
    } catch (err) {
      console.error(`Failed to initialize file logging: ${err.message}`);
    }
  }

  /**
   * Open a new log file, rotating if necessary.
   * @private
   */
  _openLogFile() {
    if (this.fileStream) {
      this.fileStream.end();
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.currentLogFile = `${this.config.file}.${timestamp}.log`;
    this.currentLogSize = 0;

    this.fileStream = fs.createWriteStream(this.currentLogFile, {
      flags: 'a',
      encoding: 'utf8',
    });

    this._rotateOldLogs();
  }

  /**
   * Rotate old log files, keeping only the most recent N files.
   * @private
   */
  _rotateOldLogs() {
    try {
      const logDir = path.dirname(this.config.file);
      const baseName = path.basename(this.config.file);
      const files = fs
        .readdirSync(logDir)
        .filter((f) => f.startsWith(baseName))
        .map((f) => ({
          name: f,
          path: path.join(logDir, f),
          mtime: fs.statSync(path.join(logDir, f)).mtime,
        }))
        .sort((a, b) => b.mtime - a.mtime);

      // Keep only maxFiles most recent logs
      for (let i = this.config.maxFiles; i < files.length; i++) {
        try {
          fs.unlinkSync(files[i].path);
        } catch (err) {
          // Ignore deletion errors
        }
      }
    } catch (err) {
      // Ignore rotation errors
    }
  }

  /**
   * Check if log file needs rotation and rotate if necessary.
   * @private
   */
  _checkRotation() {
    if (this.currentLogSize >= this.config.maxSize) {
      this._openLogFile();
    }
  }

  /**
   * Set correlation ID for request tracing.
   * @param {string} id
   */
  setCorrelationId(id) {
    this.correlationId = id;
  }

  /**
   * Clear correlation ID.
   */
  clearCorrelationId() {
    this.correlationId = null;
  }

  /**
   * Create a child logger with additional context.
   * @param {object} context
   * @returns {Logger}
   */
  child(context) {
    const child = new Logger({ component: this.component });
    child.context = { ...this.context, ...context };
    return child;
  }

  /**
   * Format a log entry based on configured format.
   * @param {string} level
   * @param {string} message
   * @param {object} metadata
   * @returns {string}
   * @private
   */
  _format(level, message, metadata) {
    const timestamp = new Date().toISOString();
    const entry = {
      timestamp,
      level,
      component: this.component,
      message,
      ...metadata,
    };

    if (this.correlationId) {
      entry.correlationId = this.correlationId;
    }

    if (this.format === 'json') {
      return JSON.stringify(entry);
    }

    if (this.format === 'pretty') {
      const color = COLORS[level] || '';
      const reset = COLORS.reset;
      const metaStr = Object.keys(metadata).length > 0 ? ' ' + JSON.stringify(metadata) : '';
      return `${color}[${timestamp}] ${level.toUpperCase()} [${this.component}]${reset} ${message}${metaStr}`;
    }

    // text format
    const metaStr = Object.keys(metadata).length > 0 ? ' ' + JSON.stringify(metadata) : '';
    return `[${timestamp}] ${level.toUpperCase()} [${this.component}] ${message}${metaStr}`;
  }

  /**
   * Write log entry to outputs.
   * @param {string} level
   * @param {string} message
   * @param {object} metadata
   * @private
   */
  _write(level, message, metadata = {}) {
    if (LOG_LEVELS[level] > this.logLevel) {
      return;
    }

    // Sanitize metadata to prevent logging sensitive data
    const sanitized = this._sanitizeMetadata(metadata);
    const formatted = this._format(level, message, sanitized);

    // Console output
    if (level === 'error') {
      console.error(formatted);
    } else {
      console.log(formatted);
    }

    // File output
    if (this.fileStream) {
      const line = formatted + '\n';
      this.fileStream.write(line);
      this.currentLogSize += Buffer.byteLength(line, 'utf8');
      this._checkRotation();
    }
  }

  /**
   * Sanitize metadata to remove sensitive information.
   * @param {object} metadata
   * @returns {object}
   * @private
   */
  _sanitizeMetadata(metadata) {
    const sanitized = { ...metadata };
    const sensitiveKeys = [
      'password',
      'secret',
      'token',
      'key',
      'privateKey',
      'sharedSecret',
      'symmetricKey',
    ];

    for (const key of Object.keys(sanitized)) {
      if (sensitiveKeys.some((s) => key.toLowerCase().includes(s))) {
        sanitized[key] = '[REDACTED]';
      }
    }

    return sanitized;
  }

  /**
   * Log an error message.
   * @param {string} message
   * @param {object|Error} metadata
   */
  error(message, metadata = {}) {
    if (metadata instanceof Error) {
      metadata = {
        error: metadata.message,
        stack: metadata.stack,
        code: metadata.code,
      };
    }
    this._write('error', message, metadata);
  }

  /**
   * Log a warning message.
   * @param {string} message
   * @param {object} metadata
   */
  warn(message, metadata = {}) {
    this._write('warn', message, metadata);
  }

  /**
   * Log an info message.
   * @param {string} message
   * @param {object} metadata
   */
  info(message, metadata = {}) {
    this._write('info', message, metadata);
  }

  /**
   * Log a debug message.
   * @param {string} message
   * @param {object} metadata
   */
  debug(message, metadata = {}) {
    this._write('debug', message, metadata);
  }

  /**
   * Log a trace message.
   * @param {string} message
   * @param {object} metadata
   */
  trace(message, metadata = {}) {
    this._write('trace', message, metadata);
  }

  /**
   * Log a security event.
   * @param {string} event
   * @param {object} metadata
   */
  security(event, metadata = {}) {
    this._write('warn', `SECURITY: ${event}`, {
      ...metadata,
      securityEvent: true,
    });
  }

  /**
   * Log an audit event (always logged regardless of level).
   * @param {string} event
   * @param {object} metadata
   */
  audit(event, metadata = {}) {
    const originalLevel = this.logLevel;
    this.logLevel = LOG_LEVELS.trace;
    this._write('info', `AUDIT: ${event}`, {
      ...metadata,
      auditEvent: true,
    });
    this.logLevel = originalLevel;
  }

  /**
   * Flush and close the logger.
   */
  close() {
    if (this.fileStream) {
      this.fileStream.end();
      this.fileStream = null;
    }
  }
}

// Singleton instance
let defaultLogger = null;

/**
 * Get the default logger instance.
 * @returns {Logger}
 */
function getLogger(component) {
  if (!defaultLogger) {
    defaultLogger = new Logger({ component: component || 'nullwire' });
  }
  if (component && component !== defaultLogger.component) {
    return new Logger({ component });
  }
  return defaultLogger;
}

/**
 * Create a new logger instance with specific configuration.
 * @param {object} options
 * @returns {Logger}
 */
function createLogger(options) {
  return new Logger(options);
}

module.exports = {
  getLogger,
  createLogger,
  Logger,
  LOG_LEVELS,
};
