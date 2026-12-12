# Changelog

All notable changes to **Show Me The Receipts (`git-receipts`)** are documented here.

## [2.3.0] - 2026-12-13

### Added
- **GitHub Check-Runs & Commit-Status CI Ledger Hydration**: `audit-pr`, MCP `receipts_audit_pr`, `action/index.mjs`, and the Browser Playground (`docs/index.html`) now automatically convert completed GitHub Check Runs (and legacy Commit Statuses) into hash-chained `LedgerEntry` receipts via `fetchGitHubCheckLedger` (`src/core/pr-url.ts`, `src/node/github-pr.ts`, `src/action/github-action.ts`), preventing false `SMR-001` alarms on CI-verified PRs while still catching red checks.
- **1-Click Live Playground PR Demos & Deep Links**: Added 1-click sample PR buttons (`honojs/hono#5705`, `vitest-dev/vitest#12226`), `Copy ?pr= Link`, and a Browser Playground link inside GitHub Action PR comments (`src/core/renderers/markdown.ts`).

### Fixed
- **Zero-404 Onboarding Across `init --all`, Hooks & Docs**: Replaced failing `npx --no-install git-receipts` calls and foreign `./dist/cli.js` hook collisions with local-binary-first / `npx -y github:lohyeulam-stack/show-me-the-receipts` resolution across `src/node/init.ts`, `INSTALL.md`, `README.md`, `README.zh-CN.md`, and Playground Tab 3 (24/24 tests passing).

## [2.2.0] - 2026-12-07

### Added
- **Zero-404 Global `npx` Launcher (`bin/cli.mjs`)**: Added tracked `bin/cli.mjs` entrypoint wired via `package.json` `"bin"` and hardened `isDirectEntrypoint()` in `src/cli.ts`, making `npx -y github:lohyeulam-stack/show-me-the-receipts <cmd>` and direct `hooks/cli.bundle.mjs` execution work reliably everywhere.
- **60-PR Empirical Field Study (`docs/study.html`)**: Published an interactive anonymized report auditing 60 merged public TypeScript & Python PRs (`791` files, `+43,595 / -5,297` lines) plus `?pr=` deep-linking in `docs/index.html`.

### Fixed
- **Detector Self-Audit Hardening (`SMR-004`, `SMR-006`, `SMR-008`)**: Eliminated 5 real-world false positives discovered during the 60-PR study while keeping the 50-scenario benchmark at 100% Precision / 100% Recall / 0% FPR and expanding tests to 19 suites:
  - `SMR-006`: Accept multi-letter Ruff/Flake8 rule codes (`# noqa: BLE001`) and line-scoped `eslint-disable-next-line <rule>` justified by an explanatory prose comment right above.
  - `SMR-004`: Exempt conditional runtime environment guards (`if not env.get(...): pytest.skip(...)` / Go `t.Skip`) while still catching unconditional skips.
  - `SMR-008`: Exempt explicitly guarded `"not supported"` / `"unsupported"` `NotImplementedError` rejection branches inside `if` blocks.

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
