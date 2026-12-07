# Changelog

All notable changes to **Show Me The Receipts (`git-receipts`)** are documented here.

## [2.1.0] - 2026-12-07

### Added
- **Zero-Clone Public GitHub PR Auditor (`audit-pr`)**: Run `npx git-receipts audit-pr https://github.com/owner/repo/pull/123` (or `owner/repo#123`) directly from the CLI, MCP tool `receipts_audit_pr`, or the Browser Playground PR URL bar to inspect any public PR diff + description and generate a Thermal Receipt SVG/Markdown/SARIF without cloning.
- **Playground Preview Screenshot**: Added live Playground preview screenshot to documentation and updated MCP tool count to 6.

## [2.0.0] - 2026-12-07

### Added
- **Zero-Dependency Deterministic Core (`src/core/`)**: Isomorphic TypeScript parser, multi-language lexer (`ts`, `js`, `python`, `go`, `rust`, `java`, `yaml`, `json`), bilingual EN/ZH claim parser, and 12 deterministic anti-cheating detectors (`SMR-001`..`SMR-012`).
- **SHA-256 Hash-Chained Execution Ledger (`.receipts/ledger.jsonl`)**: `receipts run -- <cmd>` executes commands and records tamper-evident cryptographic receipts.
- **4 Renderers**: Terminal ANSI serrated receipt, standalone Thermal Receipt SVG (`BUSTED` / `SUSPICIOUS` / `VERIFIED`), GitHub PR Markdown comment, and SARIF 2.1.0.
- **Cross-Ecosystem Hooks & Guards**: Claude Code (`PreToolUse`, `PostToolUse`, `Stop` with `stop_hook_active` anti-loop guard), Git `pre-commit` hook, Cursor `.mdc` rules, Codex `AGENTS.md`, and `receipts init --all`.
- **Stdio MCP Server (`receipts mcp`)**: Zero-dep JSON-RPC 2.0 server exposing 5 forensic tools (`receipts_run_verified`, `receipts_audit_diff`, `receipts_verify_claims`, `receipts_generate`, `receipts_ledger_status`).
- **GitHub Action (`action.yml` + `action/index.mjs`)**: Self-contained PR audit gate posting idempotent Markdown receipt comments and SARIF reports.
- **Interactive Browser Playground & Local Audit Studio (`docs/index.html` + `receipts ui`)**: Zero-install SVG builder + in-browser 50-case benchmark runner.
- **50-Scenario Ground-Truth Benchmark (`receipts bench`)**: Measured 100% Precision (30 TP / 0 FP), 100% Recall (30 TP / 0 FN), 100% F1, 0% FPR in 31ms.

### Preserved
- Full v0.1.0 evidence-first writing & reporting `SKILL.md` discipline, `.cursor/skills/` mirror, `SessionStart` always-on flag (`~/.claude/.show-me-the-receipts-always`), and MIT license.

## [0.1.0] - 2026-09-25
- Initial release of `show-me-the-receipts` agent skill and `SessionStart` always-on hook.
