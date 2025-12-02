const { PassThrough } = require('stream');
const { encodeMessage, createMessageStream } = require('../../../src/common/framing');

describe('framing utilities', () => {
  test('encodeMessage and createMessageStream round-trip JSON payloads', (done) => {
    const socket = new PassThrough();
    const messages = [];

    createMessageStream(socket, (msg) => {
      messages.push(msg);
      if (messages.length === 1) {
        expect(messages[0]).toEqual({ type: 'PING', value: 42 });
        done();
      }
    });

    const frame = encodeMessage({ type: 'PING', value: 42 });
    socket.write(frame.slice(0, 3));
    socket.write(frame.slice(3));
  });

  test('multiple frames back-to-back are parsed individually', (done) => {
    const socket = new PassThrough();
    const messages = [];

    createMessageStream(socket, (msg) => {
      messages.push(msg);
      if (messages.length === 2) {
        expect(messages[0]).toEqual({ a: 1 });
        expect(messages[1]).toEqual({ b: 2 });
        done();
      }
    });

    socket.write(Buffer.concat([encodeMessage({ a: 1 }), encodeMessage({ b: 2 })]));
  });
});
