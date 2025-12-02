# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Initial project setup
- End-to-end encrypted 1:1 terminal chat
- X25519 key exchange (ECDH)
- XChaCha20-Poly1305 authenticated encryption
- Safety code fingerprint verification
- Ephemeral session management
- CLI client with host/join commands
- TCP relay server
- Chat commands: `/quit`, `/clear`, `/panic`, `/abort`
- Environment variable configuration
- Cross-platform binary builds (Linux, macOS, Windows)
- GitHub Actions CI/CD workflows
- Comprehensive documentation

### Security

- No persistent storage of messages or keys
- Memory-only session state
- Blind relay server design

## [0.1.0] - 2025-12-03

### Added

- Initial release
- Basic 1:1 encrypted chat functionality
- Client CLI application
- Relay server implementation
- Safety code verification system
- Pre-built binaries for Linux, macOS, and Windows

[unreleased]: https://github.com/Thavarshan/nullwire/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Thavarshan/nullwire/releases/tag/v0.1.0
