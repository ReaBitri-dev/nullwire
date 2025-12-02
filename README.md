# Nullwire

[![CI](https://github.com/Thavarshan/nullwire/actions/workflows/ci.yml/badge.svg)](https://github.com/Thavarshan/nullwire/actions/workflows/ci.yml)
[![Release](https://github.com/Thavarshan/nullwire/actions/workflows/release.yml/badge.svg)](https://github.com/Thavarshan/nullwire/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Nullwire is a secure, ephemeral, end-to-end encrypted 1:1 terminal chat system. A lightweight TCP relay keeps only in-memory session state, while clients handle key exchange and message encryption directly. No chat history is persisted anywhere.

## Features

- **End-to-End Encryption**: Messages are encrypted using XChaCha20-Poly1305 with ephemeral X25519 key exchange
- **Ephemeral Sessions**: No persistent storage - sessions and keys live only in memory
- **1:1 Terminal Chat**: Direct peer-to-peer conversations through a blind relay server
- **Safety Code Verification**: Fingerprint-based manual verification of secure connections
- **Cross-Platform CLI**: Standalone binaries for Linux, macOS, and Windows
- **Zero Trust Server**: The relay server never sees plaintext messages

## Security Model

- **1:1 sessions only**: Server acts as a blind relay and never sees plaintext
- **Ephemeral design**: Sessions and keys exist only in memory; when both peers disconnect, everything is gone
- **Modern cryptography**:
  - X25519 for key exchange (ECDH)
  - XChaCha20-Poly1305 for authenticated encryption
  - SHA-256 for fingerprint derivation
- **Safety code fingerprint**: Derived from the symmetric key for manual verification
- **No persistence**: No logs, no history, no database

> **⚠️ Important**: This is an experimental learning tool, **not a formally audited secure messenger**. Use at your own risk.

## Installation

### Pre-built Binaries

Download the latest release for your platform:

- [Linux x64](https://github.com/Thavarshan/nullwire/releases/latest/download/nullwire-linux-x64)
- [macOS x64](https://github.com/Thavarshan/nullwire/releases/latest/download/nullwire-macos-x64)
- [Windows x64](https://github.com/Thavarshan/nullwire/releases/latest/download/nullwire-win-x64.exe)

On Linux/macOS, make the binary executable:

```bash
chmod +x nullwire-linux-x64
mv nullwire-linux-x64 /usr/local/bin/nullwire
```

### From Source

Requirements: Node.js >= 18

```bash
# Clone the repository
git clone https://github.com/Thavarshan/nullwire.git
cd nullwire

# Install dependencies
npm install

# Link for local development
npm link
```

## Quick Start

### Running the Relay Server

The relay server facilitates connections between clients:

```bash
# From source
npm run dev:server

# Or directly
node src/server/index.js
```

Server defaults to `0.0.0.0:4444`. Configure with environment variables:

- `NULLWIRE_HOST` - Bind address (default: `0.0.0.0`)
- `NULLWIRE_PORT` - Bind port (default: `4444`)

### Starting a Chat Session

**Host a session** (Person A):

```bash
nullwire host
```

This will display a session code (e.g., `ABC123`) and a safety code fingerprint.

**Join a session** (Person B):

```bash
nullwire join ABC123
```

Both parties will see safety code fingerprints. Verify they match through a separate channel (e.g., phone call) to ensure secure connection.

### Chat Commands

While connected:

- `/quit` - Disconnect and exit gracefully
- `/clear` - Clear the terminal screen
- `/panic` or `/abort` - Immediately wipe keys and exit

## Development

### Project Structure

```text
nullwire/
├── src/
│   ├── client/          # Client CLI and crypto logic
│   │   ├── cli.js       # Entry point
│   │   ├── clientApp.js # Host/join flows
│   │   ├── crypto.js    # Key exchange & encryption
│   │   └── protocolClient.js
│   ├── server/          # Relay server
│   │   ├── index.js     # Server entry point
│   │   ├── protocol.js
│   │   ├── sessionManager.js
│   │   └── clientConnection.js
│   └── common/          # Shared utilities
│       ├── framing.js
│       ├── fingerprint.js
│       └── logger.js
├── .github/
│   └── workflows/       # CI/CD pipelines
└── package.json
```

### Running Tests

```bash
npm test
```

### Linting

```bash
npm run lint
```

### Building Binaries

Build standalone executables for all platforms:

```bash
npm run build:client:all
```

Or build for specific platforms:

```bash
npm run build:client:linux    # Linux x64
npm run build:client:macos    # macOS x64
npm run build:client:win      # Windows x64
```

Binaries will be created in the `dist/` directory.

## Configuration

### Client Configuration

Connect to a custom relay server:

```bash
export NULLWIRE_SERVER_HOST=your-server.com
export NULLWIRE_SERVER_PORT=4444
nullwire host
```

### Server Configuration

```bash
export NULLWIRE_HOST=0.0.0.0
export NULLWIRE_PORT=8080
npm run dev:server
```

## Contributing

We welcome contributions! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## Security

This project is experimental and educational. For security concerns or to report vulnerabilities, see [SECURITY.md](SECURITY.md).

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

Built with:

- [@noble/curves](https://github.com/paulmillr/noble-curves) - Elliptic curve cryptography
- [@noble/ciphers](https://github.com/paulmillr/noble-ciphers) - Authenticated encryption
- [@noble/hashes](https://github.com/paulmillr/noble-hashes) - Cryptographic hash functions

## Roadmap

- [ ] Group chat support
- [ ] File transfer capabilities
- [ ] Mobile client applications
- [ ] Improved key verification UI
- [ ] Optional message persistence (encrypted)
- [ ] WebSocket support for browser clients

## FAQ

**Q: Is this production-ready?**
A: No. This is an experimental learning project and has not been formally audited.

**Q: Can the server read my messages?**
A: No. The server only relays encrypted packets between clients.

**Q: Are messages stored anywhere?**
A: No. Everything lives in memory and is wiped when sessions end.

**Q: What happens if I lose connection?**
A: The session ends and all keys are wiped. You'll need to start a new session.

**Q: Can I host my own relay server?**
A: Yes! Just run the server component and point clients to it using environment variables.

## Support

- Report bugs: [GitHub Issues](https://github.com/Thavarshan/nullwire/issues)
- Discussions: [GitHub Discussions](https://github.com/Thavarshan/nullwire/discussions)
