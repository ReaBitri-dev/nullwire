// Minimal structured logger used across server and client. Intentionally small
// to avoid dependencies and to make sure secrets are not logged.

const LEVELS = {
  info: 'INFO',
  warn: 'WARN',
  error: 'ERROR',
};

/**
 * Log with a timestamped prefix. Avoid logging secrets: only send identifiers
 * or non-sensitive metadata.
 * @param {'info'|'warn'|'error'} level - Log level selector.
 * @param {string} message - Human-readable message.
 * @param {object} [meta] - Optional structured context (non-secret).
 */
function log(level, message, meta) {
  const tag = LEVELS[level] || LEVELS.info;
  const ts = new Date().toISOString();
  if (meta) {
    console[level](`[${ts}] [${tag}] ${message}`, meta);
  } else {
    console[level](`[${ts}] [${tag}] ${message}`);
  }
}

module.exports = {
  info: (msg, meta) => log('info', msg, meta),
  warn: (msg, meta) => log('warn', msg, meta),
  error: (msg, meta) => log('error', msg, meta),
};
