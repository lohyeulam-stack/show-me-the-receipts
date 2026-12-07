# Agent guide

This file is the map for agents working with [show-me-the-receipts](https://github.com/lohyeulam-stack/show-me-the-receipts) (`git-receipts` v2.0.0). Read it after locating or installing the repository.

## Start here

1. Read `README.md` for purpose, benchmark stats, and CLI/Hook/MCP/Action workflows.
2. Read `INSTALL.md` for installation across Claude Code, Codex, Cursor, OpenCode, Git hooks, and GitHub Actions.
3. Read `skills/show-me-the-receipts/SKILL.md` for the canonical evidence-first ruleset.
4. Inspect `src/core/` (zero-dependency isomorphic verification engine) or `src/node/` (CLI, hooks, ledger, MCP server, local UI).

Do not read secrets, home-directory configuration, or unrelated files. Do not execute `--no-verify`, `HUSKY=0`, or bypass flags.

## Repository map

| Area | Location | Purpose |
| --- | --- | --- |
| Core verification engine | `src/core/` | Zero-Node-dep isomorphic parser, lexer, 12 detectors (`SMR-001`..`SMR-012`), benchmark corpus, SVG/Markdown/SARIF/Terminal renderers. |
| Node runtime | `src/node/` | Git bridge, hash-chained `.receipts/ledger.jsonl`, Claude/Git hooks, `init`, stdio MCP server, local Audit Studio server. |
| CLI & exports | `src/cli.ts`, `src/index.ts` | `receipts` / `git-receipts` CLI and public TypeScript API. |
| GitHub Action | `src/action/github-action.ts`, `action.yml`, `action/index.mjs` | Self-contained `action/index.mjs` PR audit & idempotent comment bot. |
| Browser playground | `src/browser/`, `docs/index.html` | Interactive Forensic Auditor + 50-case in-browser benchmark + setup generator. |
| Canonical skill | `skills/show-me-the-receipts/SKILL.md` | Source of truth for the evidence-first writing & engineering ruleset. |
| Skill mirror | `.cursor/skills/show-me-the-receipts/SKILL.md` | Cursor-compatible copy; must remain byte-identical to canonical skill. |
| Claude plugin & hooks | `.claude-plugin/`, `hooks/` | `SessionStart`, `PreToolUse`, `PostToolUse`, `Stop` cross-platform hooks. |
| Tests | `tests/*.test.mjs` | Native `node:test` test suite covering parsers, detectors, ledger, renderers, hooks, MCP, CLI E2E, and 50-case benchmark. |

## Verification discipline

Never claim checks pass without running them after your final edit:

```bash
npm run typecheck
npm run build
npm test
npm run bench
node dist/cli.js audit --cwd .
node hooks/always-on.mjs
git diff --check
```

Keep `skills/show-me-the-receipts/SKILL.md` and `.cursor/skills/show-me-the-receipts/SKILL.md` byte-identical, and keep `package.json` `"dependencies": {}` strictly empty.
