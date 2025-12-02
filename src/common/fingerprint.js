// Fingerprint helper to turn derived symmetric keys into short safety codes for
// manual verification between peers. Avoids leaking the actual key material.
const { sha256 } = require('@noble/hashes/sha256');
const { bytesToHex } = require('@noble/hashes/utils');

/**
 * Generate a human-readable safety fingerprint from a symmetric key. Produces
 * short hyphenated hex groups to ease out-of-band verification with a peer.
 * @param {Uint8Array | Buffer | string} key - Symmetric key bytes (or hex string).
 * @returns {string} Fingerprint like ABCD-EF01-2345.
 */
function fingerprintFromKey(key) {
  const input = typeof key === 'string' ? Buffer.from(key, 'hex') : Buffer.from(key);
  const hash = sha256(input);
  const hex = bytesToHex(hash).slice(0, 20).toUpperCase(); // 10 bytes -> 5 groups
  const groups = hex.match(/.{1,4}/g) || [];
  return groups.join('-');
}

module.exports = {
  fingerprintFromKey,
};
