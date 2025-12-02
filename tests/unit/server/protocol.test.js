const { MESSAGE_TYPES } = require('../../../src/server/protocol');

describe('protocol constants', () => {
  test('includes all expected message types', () => {
    const expected = [
      'CREATE_SESSION_REQUEST',
      'JOIN_SESSION_REQUEST',
      'KEY_EXCHANGE_MESSAGE',
      'CHAT_MESSAGE',
      'CREATE_SESSION_RESPONSE',
      'JOIN_SESSION_RESULT',
      'PEER_JOINED_NOTIFICATION',
      'KEY_EXCHANGE_FORWARD',
      'CHAT_MESSAGE_FORWARD',
      'ERROR_MESSAGE',
      'SESSION_CLOSED_NOTIFICATION',
    ];
    expected.forEach((key) => {
      expect(MESSAGE_TYPES[key]).toBe(key);
    });
  });
});
