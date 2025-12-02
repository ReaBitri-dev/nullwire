#!/usr/bin/env node
// CLI entrypoint for Nullwire. Delegates to host/join flows implemented in
// clientApp. Intended to be invoked via `nullwire` bin.
const { startHost, startJoin } = require('./clientApp');

async function main() {
  const [, , cmd, arg] = process.argv;
  if (cmd === 'host') {
    await startHost();
    return;
  }
  if (cmd === 'join' && arg) {
    await startJoin(arg);
    return;
  }
  console.log('Usage: nullwire <host|join <sessionCode>>');
  process.exit(1);
}

// Entrypoint wrapper to surface fatal errors clearly to the user.
main().catch((err) => {
  console.error(`Fatal error: ${err.message}`);
  process.exit(1);
});
