# Contributing to Nullwire

Thank you for your interest in contributing to Nullwire! This document provides guidelines and instructions for contributing to the project.

## Code of Conduct

By participating in this project, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md). Please read it before contributing.

## How Can I Contribute?

### Reporting Bugs

Before creating a bug report, please check the [existing issues](https://github.com/Thavarshan/nullwire/issues) to avoid duplicates.

When creating a bug report, include:

- **Clear title and description**
- **Steps to reproduce** the issue
- **Expected behavior** vs **actual behavior**
- **Environment details**: OS, Node.js version, nullwire version
- **Logs or error messages** (if applicable)
- **Screenshots** (if relevant)

Use the bug report template when available.

### Suggesting Enhancements

Enhancement suggestions are tracked as GitHub issues. When creating an enhancement suggestion:

- Use a clear and descriptive title
- Provide a detailed description of the proposed feature
- Explain why this enhancement would be useful
- Include examples of how the feature would be used
- Consider potential implementation approaches

### Pull Requests

1. **Fork the repository** and create your branch from `main`
2. **Make your changes** following our coding standards
3. **Add or update tests** as needed
4. **Ensure all tests pass** by running `npm test`
5. **Ensure code is linted** by running `npm run lint`
6. **Update documentation** if needed
7. **Commit your changes** with clear, descriptive commit messages
8. **Push to your fork** and submit a pull request

#### Pull Request Guidelines

- Follow the pull request template
- Keep changes focused - one feature/fix per PR
- Write clear commit messages following conventional commits format:
  - `feat: add group chat support`
  - `fix: resolve connection timeout issue`
  - `docs: update installation instructions`
  - `refactor: simplify crypto module`
  - `test: add tests for session manager`
- Reference related issues using `#issue-number`
- Update CHANGELOG.md for significant changes
- Ensure CI checks pass

## Development Setup

### Prerequisites

- Node.js >= 18
- npm >= 9
- Git

### Setting Up Your Development Environment

```bash
# Clone your fork
git clone https://github.com/Thavarshan/nullwire.git
cd nullwire

# Install dependencies
npm install

# Link for local testing
npm link

# Run tests
npm test

# Run linter
npm run lint
```

### Project Structure

```text
nullwire/
├── src/
│   ├── client/          # Client CLI and crypto logic
│   ├── server/          # Relay server implementation
│   └── common/          # Shared utilities
├── .github/
│   ├── workflows/       # CI/CD pipelines
│   └── ISSUE_TEMPLATE/  # Issue templates
├── tests/               # Test files (if applicable)
└── docs/                # Additional documentation
```

### Running the Development Server

```bash
# Terminal 1: Start the relay server
npm run dev:server

# Terminal 2: Host a session
npm run dev:client:host

# Terminal 3: Join the session
npm run dev:client:join -- <CODE>
```

## Coding Standards

### JavaScript Style Guide

- Use ES6+ features where appropriate
- Follow existing code style (enforced by ESLint)
- Use meaningful variable and function names
- Write clear comments for complex logic
- Keep functions small and focused

### Code Organization

- Keep related functionality together
- Separate concerns (crypto, networking, UI)
- Use modules appropriately
- Avoid circular dependencies

### Testing

- Write tests for new features
- Ensure existing tests pass
- Aim for good test coverage
- Test edge cases and error conditions

### Security Considerations

This is a security-focused project. When contributing:

- Never store sensitive data in plaintext
- Use established cryptographic libraries (@noble/\*)
- Avoid introducing timing vulnerabilities
- Follow secure coding practices
- Document security implications of changes

## Commit Message Guidelines

We follow [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>: <description>

[optional body]

[optional footer]
```

Types:

- `feat`: New feature
- `fix`: Bug fix
- `docs`: Documentation changes
- `style`: Code style changes (formatting, etc.)
- `refactor`: Code refactoring
- `test`: Adding or updating tests
- `chore`: Maintenance tasks

Examples:

```text
feat: add file transfer capability

Implements basic file transfer using chunked encrypted transmission.
Includes progress indicators and checksum verification.

Closes #123
```

```text
fix: resolve memory leak in session manager

Sessions were not being properly cleaned up after disconnect,
causing memory to grow unbounded over time.
```

## Release Process

Releases are handled by maintainers:

1. Update version in package.json
2. Update CHANGELOG.md
3. Create and push a version tag: `git tag v0.2.0 && git push origin v0.2.0`
4. GitHub Actions automatically builds binaries and creates a release

## Documentation

- Update README.md for user-facing changes
- Add JSDoc comments for public APIs
- Update inline comments for complex logic
- Create separate docs for major features

## Getting Help

- Check existing [issues](https://github.com/Thavarshan/nullwire/issues) and [discussions](https://github.com/Thavarshan/nullwire/discussions)
- Ask questions in GitHub Discussions
- Reach out to maintainers for guidance

## Recognition

Contributors will be recognized in:

- The project README
- Release notes
- Git commit history

## License

By contributing to Nullwire, you agree that your contributions will be licensed under the MIT License.

---

Thank you for contributing to Nullwire!
