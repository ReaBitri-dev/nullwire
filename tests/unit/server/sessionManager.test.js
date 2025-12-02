const { SessionManager } = require('../../../src/server/sessionManager');
const ClientConnection = require('../../../src/server/clientConnection');
const net = require('net');

function makeClient() {
  const socket = new net.Socket();
  return new ClientConnection(socket);
}

describe('SessionManager', () => {
  test('creates, finds, and destroys sessions', () => {
    const mgr = new SessionManager();
    const host = makeClient();
    const session = mgr.createSession(host);
    host.session = session;

    expect(mgr.findByCode(session.code)).toBe(session);
    expect(session.clients.size).toBe(1);

    const joiner = makeClient();
    const result = mgr.addClientToSession(session, joiner);
    joiner.session = session;
    expect(result.ok).toBe(true);
    expect(session.clients.size).toBe(2);

    mgr.removeClient(joiner);
    expect(session.clients.size).toBe(1);

    mgr.removeClient(host);
    expect(mgr.findByCode(session.code)).toBeUndefined();
  });

  test('prevents adding more than two clients', () => {
    const mgr = new SessionManager();
    const c1 = makeClient();
    const c2 = makeClient();
    const c3 = makeClient();
    const session = mgr.createSession(c1);
    expect(mgr.addClientToSession(session, c2).ok).toBe(true);
    const result = mgr.addClientToSession(session, c3);
    expect(result.ok).toBe(false);
  });
});
