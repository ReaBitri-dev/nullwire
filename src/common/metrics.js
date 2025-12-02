// Comprehensive metrics collection and monitoring.
// Tracks performance, usage, and health metrics for observability.

const { getLogger } = require('./logger-enhanced');

const logger = getLogger('metrics');

/**
 * Metrics collector with various metric types.
 */
class MetricsCollector {
  constructor() {
    this.counters = new Map();
    this.gauges = new Map();
    this.histograms = new Map();
    this.startTime = Date.now();
  }

  /**
   * Increment a counter.
   * @param {string} name
   * @param {number} value
   * @param {object} labels
   */
  incrementCounter(name, value = 1, labels = {}) {
    const key = this._makeKey(name, labels);
    const current = this.counters.get(key) || 0;
    this.counters.set(key, current + value);
  }

  /**
   * Set a gauge value.
   * @param {string} name
   * @param {number} value
   * @param {object} labels
   */
  setGauge(name, value, labels = {}) {
    const key = this._makeKey(name, labels);
    this.gauges.set(key, value);
  }

  /**
   * Record a histogram value.
   * @param {string} name
   * @param {number} value
   * @param {object} labels
   */
  recordHistogram(name, value, labels = {}) {
    const key = this._makeKey(name, labels);
    if (!this.histograms.has(key)) {
      this.histograms.set(key, []);
    }
    this.histograms.get(key).push(value);

    // Keep only last 1000 values
    const values = this.histograms.get(key);
    if (values.length > 1000) {
      values.shift();
    }
  }

  /**
   * Create a key from name and labels.
   * @param {string} name
   * @param {object} labels
   * @returns {string}
   * @private
   */
  _makeKey(name, labels) {
    const labelStr = Object.entries(labels)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}="${v}"`)
      .join(',');
    return labelStr ? `${name}{${labelStr}}` : name;
  }

  /**
   * Calculate histogram percentiles.
   * @param {number[]} values
   * @param {number} percentile
   * @returns {number}
   * @private
   */
  _percentile(values, percentile) {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const index = Math.ceil((percentile / 100) * sorted.length) - 1;
    return sorted[Math.max(0, index)];
  }

  /**
   * Get all metrics in Prometheus format.
   * @returns {string}
   */
  toPrometheus() {
    const lines = [];

    // Counters
    for (const [key, value] of this.counters.entries()) {
      lines.push(`${key} ${value}`);
    }

    // Gauges
    for (const [key, value] of this.gauges.entries()) {
      lines.push(`${key} ${value}`);
    }

    // Histograms
    for (const [key, values] of this.histograms.entries()) {
      const sum = values.reduce((a, b) => a + b, 0);
      const count = values.length;
      const avg = count > 0 ? sum / count : 0;
      const p50 = this._percentile(values, 50);
      const p95 = this._percentile(values, 95);
      const p99 = this._percentile(values, 99);

      lines.push(`${key}_sum ${sum}`);
      lines.push(`${key}_count ${count}`);
      lines.push(`${key}_avg ${avg.toFixed(2)}`);
      lines.push(`${key}_p50 ${p50.toFixed(2)}`);
      lines.push(`${key}_p95 ${p95.toFixed(2)}`);
      lines.push(`${key}_p99 ${p99.toFixed(2)}`);
    }

    // Uptime
    const uptimeSeconds = Math.floor((Date.now() - this.startTime) / 1000);
    lines.push(`nullwire_uptime_seconds ${uptimeSeconds}`);

    return lines.join('\n');
  }

  /**
   * Get all metrics as JSON.
   * @returns {object}
   */
  toJSON() {
    const metrics = {
      counters: Object.fromEntries(this.counters),
      gauges: Object.fromEntries(this.gauges),
      histograms: {},
      uptime: Date.now() - this.startTime,
    };

    for (const [key, values] of this.histograms.entries()) {
      const sum = values.reduce((a, b) => a + b, 0);
      const count = values.length;
      metrics.histograms[key] = {
        count,
        sum,
        avg: count > 0 ? sum / count : 0,
        p50: this._percentile(values, 50),
        p95: this._percentile(values, 95),
        p99: this._percentile(values, 99),
      };
    }

    return metrics;
  }

  /**
   * Reset all metrics.
   */
  reset() {
    this.counters.clear();
    this.gauges.clear();
    this.histograms.clear();
    this.startTime = Date.now();
  }
}

/**
 * Application-level metrics tracker.
 */
class AppMetrics {
  constructor() {
    this.collector = new MetricsCollector();
    this.timers = new Map();
  }

  // Connection metrics
  recordConnection() {
    this.collector.incrementCounter('nullwire_connections_total');
    this.collector.incrementCounter('nullwire_connections_active', 1);
  }

  recordDisconnection() {
    this.collector.incrementCounter('nullwire_connections_active', -1);
  }

  // Session metrics
  recordSessionCreated() {
    this.collector.incrementCounter('nullwire_sessions_created_total');
    this.collector.incrementCounter('nullwire_sessions_active', 1);
  }

  recordSessionDestroyed() {
    this.collector.incrementCounter('nullwire_sessions_active', -1);
  }

  recordSessionJoin(success) {
    this.collector.incrementCounter('nullwire_session_joins_total', 1, {
      status: success ? 'success' : 'failure',
    });
  }

  // Message metrics
  recordMessageSent(type) {
    this.collector.incrementCounter('nullwire_messages_sent_total', 1, { type });
  }

  recordMessageReceived(type) {
    this.collector.incrementCounter('nullwire_messages_received_total', 1, { type });
  }

  recordMessageSize(size) {
    this.collector.recordHistogram('nullwire_message_size_bytes', size);
  }

  // Crypto metrics
  recordEncryption(durationMs) {
    this.collector.recordHistogram('nullwire_encryption_duration_ms', durationMs);
    this.collector.incrementCounter('nullwire_encryptions_total');
  }

  recordDecryption(durationMs) {
    this.collector.recordHistogram('nullwire_decryption_duration_ms', durationMs);
    this.collector.incrementCounter('nullwire_decryptions_total');
  }

  recordKeyExchange() {
    this.collector.incrementCounter('nullwire_key_exchanges_total');
  }

  // Error metrics
  recordError(type) {
    this.collector.incrementCounter('nullwire_errors_total', 1, { type });
  }

  recordSecurityEvent(event) {
    this.collector.incrementCounter('nullwire_security_events_total', 1, { event });
  }

  // Rate limiting metrics
  recordRateLimitHit(type) {
    this.collector.incrementCounter('nullwire_rate_limit_hits_total', 1, { type });
  }

  recordBan() {
    this.collector.incrementCounter('nullwire_bans_total');
  }

  // Performance metrics
  startTimer(name) {
    const id = `${name}_${Date.now()}_${Math.random()}`;
    this.timers.set(id, Date.now());
    return id;
  }

  endTimer(id, metricName) {
    const startTime = this.timers.get(id);
    if (startTime) {
      const duration = Date.now() - startTime;
      this.collector.recordHistogram(metricName, duration);
      this.timers.delete(id);
      return duration;
    }
    return 0;
  }

  // Gauge updates
  updateActiveConnections(count) {
    this.collector.setGauge('nullwire_connections_active', count);
  }

  updateActiveSessions(count) {
    this.collector.setGauge('nullwire_sessions_active', count);
  }

  updateMemoryUsage() {
    const usage = process.memoryUsage();
    this.collector.setGauge('nullwire_memory_heap_used_bytes', usage.heapUsed);
    this.collector.setGauge('nullwire_memory_heap_total_bytes', usage.heapTotal);
    this.collector.setGauge('nullwire_memory_rss_bytes', usage.rss);
  }

  // Get metrics
  getMetrics() {
    return this.collector.toJSON();
  }

  getPrometheusMetrics() {
    return this.collector.toPrometheus();
  }

  reset() {
    this.collector.reset();
    this.timers.clear();
  }
}

// Singleton instance
let instance = null;

/**
 * Get the singleton metrics instance.
 * @returns {AppMetrics}
 */
function getMetrics() {
  if (!instance) {
    instance = new AppMetrics();

    // Update memory metrics every 30 seconds
    setInterval(() => {
      instance.updateMemoryUsage();
    }, 30000);
  }
  return instance;
}

module.exports = {
  AppMetrics,
  MetricsCollector,
  getMetrics,
};
