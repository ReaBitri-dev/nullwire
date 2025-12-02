// Cryptographic helpers for Nullwire client. Handles ECDH key agreement and
// symmetric encryption for chat messages. Relies on well-audited primitives
// from @noble and Node's HKDF.
const crypto = require('crypto');
const { x25519 } = require('@noble/curves/ed25519');
const { xchacha20poly1305 } = require('@noble/ciphers/chacha');

const HKDF_INFO = Buffer.from('nullwire-handshake');

/**
 * Generate an ephemeral X25519 keypair.
 * @returns {{ publicKey: Buffer, privateKey: Buffer }} Public/private pair.
 */
function generateEphemeralKeyPair() {
  const privateKey = Buffer.from(x25519.utils.randomPrivateKey());
  const publicKey = Buffer.from(x25519.getPublicKey(privateKey));
  return { publicKey, privateKey };
}

/**
 * Derive a shared secret.
 * @param {Buffer} privateKey - Our private key.
 * @param {Buffer} peerPublicKey - Peer public key.
 * @returns {Buffer} Shared secret bytes.
 */
function deriveSharedSecret(privateKey, peerPublicKey) {
  const secret = x25519.getSharedSecret(privateKey, peerPublicKey);
  return Buffer.from(secret);
}

/**
 * Derive a symmetric key using HKDF-SHA256.
 * @param {Buffer} sharedSecret - Output of ECDH.
 * @returns {Buffer} 32-byte encryption key.
 */
function deriveSymmetricKey(sharedSecret) {
  return crypto.hkdfSync('sha256', sharedSecret, Buffer.alloc(0), HKDF_INFO, 32);
}

/**
 * Encrypt a UTF-8 message with XChaCha20-Poly1305.
 * @param {string} plaintext - User message.
 * @param {Buffer} key - Symmetric key.
 * @returns {{ nonce: string, ciphertext: string }} Base64 nonce and ciphertext.
 */
function encryptMessage(plaintext, key) {
  const nonce = crypto.randomBytes(24);
  const cipher = xchacha20poly1305(key, nonce);
  const ciphertext = cipher.encrypt(Buffer.from(plaintext, 'utf8'));
  return {
    nonce: nonce.toString('base64'),
    ciphertext: Buffer.from(ciphertext).toString('base64'),
  };
}

/**
 * Decrypt ciphertext with XChaCha20-Poly1305.
 * @param {string} b64Ciphertext - Base64 ciphertext.
 * @param {string} b64Nonce - Base64 nonce.
 * @param {Buffer} key - Symmetric key.
 * @returns {string} UTF-8 plaintext on success.
 */
function decryptMessage(b64Ciphertext, b64Nonce, key) {
  const nonce = Buffer.from(b64Nonce, 'base64');
  const cipher = xchacha20poly1305(key, nonce);
  const plaintext = cipher.decrypt(Buffer.from(b64Ciphertext, 'base64'));
  return Buffer.from(plaintext).toString('utf8');
}

/**
 * Best-effort key wipe.
 * @param {Buffer} key - Buffer to zero out.
 */
function wipeKey(key) {
  if (!key) return;
  try {
    key.fill(0);
  } catch (_err) {
    // ignore
  }
}

module.exports = {
  generateEphemeralKeyPair,
  deriveSharedSecret,
  deriveSymmetricKey,
  encryptMessage,
  decryptMessage,
  wipeKey,
};
