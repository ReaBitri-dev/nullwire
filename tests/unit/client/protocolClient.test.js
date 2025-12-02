const { PassThrough } = require('stream');
const { sendMessage, MESSAGE_TYPES } = require('../../../src/client/protocolClient');
const { createMessageStream } = require('../../../src/common/framing');

describe('protocolClient sendMessage', () => {
  test('frames and writes JSON over socket', (done) => {
    const socket = new PassThrough();
    const messages = [];
    createMessageStream(socket, (msg) => messages.push(msg));

    const payload = { type: MESSAGE_TYPES.CHAT_MESSAGE, ciphertext: 'abc', nonce: '123' };
    sendMessage(socket, payload);

    setImmediate(() => {
      expect(messages[0]).toEqual(payload);
      done();
    });
  });
});
