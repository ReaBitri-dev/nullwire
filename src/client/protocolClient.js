// Client-side protocol helpers. This thin wrapper keeps the encoding logic
// centralized for all outbound messages.
const { encodeMessage } = require('../common/framing');
const { MESSAGE_TYPES } = require('../server/protocol');

/**
 * Send a framed message on a socket using the shared encoding helper.
 * @param {import('net').Socket} socket - Connected TCP socket.
 * @param {object} obj - JSON message to send.
 */
function sendMessage(socket, obj) {
  const payload = encodeMessage(obj);
  socket.write(payload);
}

module.exports = {
  MESSAGE_TYPES,
  sendMessage,
};
