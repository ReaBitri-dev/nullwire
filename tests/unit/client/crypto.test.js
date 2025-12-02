const {
  generateEphemeralKeyPair,
  deriveSharedSecret,
  deriveSymmetricKey,
  encryptMessage,
  decryptMessage,
} = require('../../../src/client/crypto');

describe('crypto helpers', () => {
  test('derives matching symmetric keys and decrypts encrypted payloads', () => {
    const alice = generateEphemeralKeyPair();
    const bob = generateEphemeralKeyPair();

    const aliceSecret = deriveSharedSecret(alice.privateKey, bob.publicKey);
    const bobSecret = deriveSharedSecret(bob.privateKey, alice.publicKey);

    const aliceKey = Buffer.from(deriveSymmetricKey(aliceSecret));
    const bobKey = Buffer.from(deriveSymmetricKey(bobSecret));

    expect(aliceKey.toString('hex')).toBe(bobKey.toString('hex'));

    const plaintext = 'hello secure world';
    const { nonce, ciphertext } = encryptMessage(plaintext, aliceKey);
    const decoded = decryptMessage(ciphertext, nonce, bobKey);
    expect(decoded).toBe(plaintext);
  });
});
