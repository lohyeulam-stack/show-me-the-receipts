# Security Policy

## Reporting a Vulnerability

Please report security issues privately by emailing `lohyeulam@gmail.com` or opening a private GitHub Security Advisory at https://github.com/lohyeulam-stack/show-me-the-receipts/security/advisories/new.

## Security Guarantees & Threat Model

- **Zero Runtime Dependencies**: `git-receipts` declares `"dependencies": {}` to minimize supply-chain attack surface.
- **100% Local Offline Execution**: The CLI, MCP server, hooks, and Browser Playground never transmit source code, git diffs, or secrets to any third-party LLM or telemetry endpoint.
- **No Shell Injection in Git Helpers**: All `git` invocations in `src/node/git.ts` use `execFileSync('git', args)` with explicit argument arrays.
- **Secret Handling**: `SMR-011` detects potential credential leaks locally and redacts matched tokens (`[REDACTED SECRET CANDIDATE]`) before rendering receipts.
