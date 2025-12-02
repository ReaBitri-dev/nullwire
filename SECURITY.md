# Security Policy

## Important Notice

Nullwire is an **experimental learning project** designed for educational purposes. It has **not undergone formal security audits** and should not be used for production communications requiring strong security guarantees.

## Supported Versions

We provide security updates for the following versions:

| Version | Supported          |
| ------- | ------------------ |
| 0.1.x   | :white_check_mark: |
| < 0.1   | :x:                |

## Security Model

### What Nullwire Does

- **End-to-end encryption** using XChaCha20-Poly1305
- **Ephemeral key exchange** using X25519 (ECDH)
- **Forward secrecy** through ephemeral keys
- **Safety code verification** for manual MITM detection
- **No persistent storage** of messages or keys
- **Blind relay server** that never sees plaintext

### What Nullwire Does NOT Do

- **No formal security audit** has been conducted
- **No message authentication** beyond transport-level AEAD
- **No identity verification** (anonymous sessions)
- **No protection against traffic analysis**
- **No replay protection** beyond session scope
- **No protection if relay server is malicious** (could perform MITM if users don't verify safety codes)

### Threat Model

Nullwire is designed to protect against:

- Passive eavesdroppers on the network
- Honest-but-curious relay servers
- Casual network monitoring

Nullwire does NOT protect against:

- Active man-in-the-middle attacks (unless users verify safety codes)
- Malicious relay servers (without safety code verification)
- Endpoint compromise
- Side-channel attacks
- Traffic analysis by sophisticated adversaries
- State-level adversaries

## Reporting a Vulnerability

We take security seriously, even for experimental projects. If you discover a security vulnerability, please follow responsible disclosure:

### How to Report

**Please DO NOT open a public issue for security vulnerabilities.**

Instead:

1. **Email**: Send details to [tjthavarshan@gmail.com]
2. **Subject**: Use "SECURITY: Nullwire Vulnerability Report"
3. **Include**:
   - Description of the vulnerability
   - Steps to reproduce
   - Potential impact
   - Suggested fix (if any)
   - Your contact information for follow-up

### What to Expect

- **Acknowledgment**: Within 48 hours
- **Initial assessment**: Within 1 week
- **Status updates**: Every 1-2 weeks
- **Resolution timeline**: Depends on severity
  - Critical: 7-14 days
  - High: 14-30 days
  - Medium: 30-60 days
  - Low: 60-90 days

### Disclosure Policy

- We ask for a **90-day disclosure window** before public disclosure
- We will coordinate with you on timing
- We will credit you (if desired) in release notes and security advisories
- We may request CVE assignment for significant vulnerabilities

## Security Best Practices

If you use Nullwire, follow these best practices:

### For Users

1. **Always verify safety codes** through a separate trusted channel (phone call, in person, etc.)
2. **Use trusted relay servers** - run your own if possible
3. **Don't share sensitive information** without verifying safety codes
4. **Keep software updated** to the latest version
5. **Understand the limitations** - this is experimental software
6. **Don't rely on Nullwire** for life-or-death communications

### For Relay Server Operators

1. **Keep Node.js updated** to the latest LTS version
2. **Use firewall rules** to restrict access if needed
3. **Monitor for abuse** (excessive connections, DoS attempts)
4. **Use HTTPS reverse proxy** if exposing publicly
5. **Consider rate limiting** to prevent abuse
6. **Review logs regularly** (though Nullwire doesn't log much by design)

### For Developers

1. **Never store keys persistently** without explicit user consent
2. **Wipe sensitive data** from memory when no longer needed
3. **Use constant-time comparisons** for cryptographic operations
4. **Avoid logging sensitive information**
5. **Follow the principle of least privilege**
6. **Keep dependencies updated** (especially @noble/\* crypto libraries)

## Known Limitations

These are known limitations, not bugs:

- **No identity system**: Users are anonymous by session code only
- **No message history**: By design, nothing is persisted
- **Single session per code**: No multi-device support
- **No group chat**: Only 1:1 conversations supported
- **No file transfer verification**: Files could be corrupted or tampered with
- **Relay dependency**: Requires trust in relay server (mitigated by E2EE and safety codes)

## Cryptographic Primitives

Nullwire uses well-established cryptographic libraries:

- [@noble/curves](https://github.com/paulmillr/noble-curves) - X25519 key exchange
- [@noble/ciphers](https://github.com/paulmillr/noble-ciphers) - XChaCha20-Poly1305 AEAD
- [@noble/hashes](https://github.com/paulmillr/noble-hashes) - SHA-256 for fingerprints

These libraries are widely reviewed and maintained by security experts.

## Security Updates

Security updates will be:

- Released as soon as possible after verification
- Announced in GitHub Security Advisories
- Documented in CHANGELOG.md with `[SECURITY]` prefix
- Tagged with version bumps following semantic versioning

## Bug Bounty

We currently **do not offer a bug bounty program** as this is a non-commercial, educational project. However, we deeply appreciate responsible security research and will acknowledge contributors in our documentation.

## Contact

For security concerns: [tjthavarshan@gmail.com]

For general questions: [GitHub Issues](https://github.com/Thavarshan/nullwire/issues)

---

**Remember**: Nullwire is experimental software. Use at your own risk.
