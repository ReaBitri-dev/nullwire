const { TextDecoder, TextEncoder } = require('util');

// Framing helpers implement a simple length-prefixed JSON protocol so both
// server and client can reliably reassemble messages on raw TCP streams.

// UTF-8 helpers reused by both encoder and decoder.
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Encode a JSON-serializable object into a length-prefixed buffer. The prefix is
 * a 4-byte big-endian unsigned integer representing the payload length.
 * @param {object} obj - JSON-serializable payload to send across the wire.
 * @returns {Buffer} Buffer ready to be written to a TCP socket.
 */
function encodeMessage(obj) {
  const json = JSON.stringify(obj);
  const body = Buffer.from(encoder.encode(json));
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(body.length, 0);
  return Buffer.concat([prefix, body]);
}

/**
 * Create a streaming parser for framed messages on a TCP socket. Accumulates
 * partial chunks until an entire frame is available, decodes JSON, and invokes
 * the callback per parsed message.
 * @param {import('net').Socket} socket - TCP socket to listen to.
 * @param {(obj: object) => void} onMessage - Handler invoked with parsed JSON object.
 */
function createMessageStream(socket, onMessage) {
  let buffer = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const len = buffer.readUInt32BE(0);
      if (buffer.length < 4 + len) break;
      const body = buffer.slice(4, 4 + len);
      buffer = buffer.slice(4 + len);
      try {
        const obj = JSON.parse(decoder.decode(body));
        onMessage(obj);
      } catch (err) {
        // Malformed payload; close connection to avoid undefined state.
        socket.destroy();
        return;
      }
    }
  });
}

module.exports = {
  encodeMessage,
  createMessageStream,
};
