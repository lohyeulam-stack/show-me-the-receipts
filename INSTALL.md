# Installation Guide

## 1. CLI + Cross-Agent Guardrails (Recommended)

Zero runtime dependencies (`Node.js >= 20`):

```bash
# Try immediately from GitHub (no clone or npm install required)
npx -y github:lohyeulam-stack/show-me-the-receipts demo
npx -y github:lohyeulam-stack/show-me-the-receipts audit-pr https://github.com/owner/repo/pull/123

# Auto-configure Claude Code hooks, Codex AGENTS.md, Cursor rules, Git hook, GitHub Action & MCP
npx -y github:lohyeulam-stack/show-me-the-receipts init --all

# Or via npm package `git-receipts`:
npx git-receipts init --all
npx git-receipts init --claude --mcp --git
```

Verify installation:

```bash
npx git-receipts run -- npm test
npx git-receipts audit --claim "Verified tests pass."
npx git-receipts ui        # Opens local Audit Studio in your browser
npx git-receipts bench     # Runs the 50-scenario deterministic benchmark
```

---

<details>
<summary><strong>Claude Code Plugin (Hooks + /show-me-the-receipts Skill)</strong></summary>

```bash
claude plugin marketplace add lohyeulam-stack/show-me-the-receipts
claude plugin install show-me-the-receipts@show-me-the-receipts
```

Included hooks in `hooks/hooks.json`:
- `PreToolUse` (`Bash`): blocks `--no-verify`, `git commit -n`, `HUSKY=0`, `|| true` bypasses.
- `PostToolUse` (`Bash|Edit|Write|MultiEdit`): logs real command exit codes and file edits into `.receipts/ledger.jsonl`.
- `Stop`: audits final claim + live git diff against the ledger before letting the agent declare done (with `stop_hook_active` anti-loop guard).
- `SessionStart`: optional always-on SKILL ruleset injection when `~/.claude/.show-me-the-receipts-always` exists.

</details>

<details>
<summary><strong>MCP Server (Claude Code, Claude Desktop, Cursor, Codex, Windsurf)</strong></summary>

Add to `.mcp.json` or run `npx -y github:lohyeulam-stack/show-me-the-receipts init --mcp`:

```json
{
  "mcpServers": {
    "show-me-the-receipts": {
      "command": "npx",
      "args": ["-y", "github:lohyeulam-stack/show-me-the-receipts", "mcp"]
    }
  }
}
```

Tools exposed:
- `receipts_run_verified`
- `receipts_audit_diff`
- `receipts_verify_claims`
- `receipts_generate`
- `receipts_ledger_status`

</details>

<details>
<summary><strong>GitHub Actions PR Gate</strong></summary>

Add `.github/workflows/receipts.yml` (or run `npx git-receipts init --github-action`):

```yaml
name: Show Me The Receipts
on:
  pull_request:
    types: [opened, synchronize, reopened, edited]

permissions:
  contents: read
  pull-requests: write
  security-events: write

jobs:
  receipts:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: lohyeulam-stack/show-me-the-receipts@v2
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
          fail-on: critical
          post-comment: "true"
```

</details>

<details>
<summary><strong>OpenAI Codex / OpenCode / Cursor / Pi / Web LLMs</strong></summary>

- **Codex / OpenCode**: `npx git-receipts init --codex` injects the receipts discipline block into `AGENTS.md`. You can also copy `skills/show-me-the-receipts/SKILL.md` into `~/.codex/skills/`.
- **Cursor**: `npx git-receipts init --cursor` creates `.cursor/rules/show-me-the-receipts.mdc`. Skill mirror is at `.cursor/skills/show-me-the-receipts/SKILL.md`.
- **Pi**: Supported natively via `"pi": { "skills": ["./skills"] }`.
- **Web LLMs**: Paste `skills/show-me-the-receipts/SKILL.md` (below frontmatter) into system instructions.

</details>
