import fs from "node:fs";
import path from "node:path";
import { defaultConfigJson } from "./config.js";

export interface InitOptions {
  all?: boolean;
  claude?: boolean;
  codex?: boolean;
  cursor?: boolean;
  git?: boolean;
  githubAction?: boolean;
  mcp?: boolean;
}

export interface InitResult {
  updatedFiles: string[];
  notes: string[];
}

const AGENTS_MARKER_START = "<!-- show-me-the-receipts:start -->";
const AGENTS_MARKER_END = "<!-- show-me-the-receipts:end -->";

function mergeJsonObject(targetPath: string, updater: (current: Record<string, unknown>) => Record<string, unknown>): void {
  let existing: Record<string, unknown> = {};
  if (fs.existsSync(targetPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(targetPath, "utf8")) as Record<string, unknown>;
    } catch {
      existing = {};
    }
  }
  const next = updater(existing);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
}

function appendLineIfMissing(filePath: string, line: string): boolean {
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const lines = existing.split(/\r?\n/).map((l) => l.trim());
  if (lines.includes(line.trim())) return false;
  const suffix = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
  fs.writeFileSync(filePath, `${existing}${suffix}${line}\n`, "utf8");
  return true;
}

const GITHUB_NPX_SPEC = "github:lohyeulam-stack/show-me-the-receipts";

function buildHookCmd(hookSubcmd: string): string {
  return `node -e "const fs=require('node:fs'),cp=require('node:child_process'),p=require('node:path');const w=process.platform==='win32';const lb=p.join('node_modules','.bin',w?'git-receipts.cmd':'git-receipts');const self=fs.existsSync('hooks/cli.bundle.mjs')&&fs.existsSync('package.json')&&fs.readFileSync('package.json','utf8').includes('git-receipts');const cmd=self?process.execPath:fs.existsSync(lb)?lb:(w?'npx.cmd':'npx');const args=self?['hooks/cli.bundle.mjs','hook','${hookSubcmd}']:fs.existsSync(lb)?['hook','${hookSubcmd}']:['-y','${GITHUB_NPX_SPEC}','hook','${hookSubcmd}'];const r=cp.spawnSync(cmd,args,{stdio:'inherit',shell:w&&cmd!==process.execPath});process.exit(r.status??0)"`;
}

export function initEcosystem(cwd: string, options: InitOptions): InitResult {
  const updatedFiles: string[] = [];
  const notes: string[] = [];

  const enableAll =
    Boolean(options.all) ||
    (!options.claude &&
      !options.codex &&
      !options.cursor &&
      !options.git &&
      !options.githubAction &&
      !options.mcp);

  const wantClaude = enableAll || Boolean(options.claude);
  const wantCodex = enableAll || Boolean(options.codex);
  const wantCursor = enableAll || Boolean(options.cursor);
  const wantGit = enableAll || Boolean(options.git);
  const wantGithubAction = enableAll || Boolean(options.githubAction);
  const wantMcp = enableAll || Boolean(options.mcp);

  // 1. Ensure .receiptsrc.json and .gitignore
  const rcPath = path.join(cwd, ".receiptsrc.json");
  if (!fs.existsSync(rcPath)) {
    fs.writeFileSync(rcPath, defaultConfigJson(), "utf8");
    updatedFiles.push(".receiptsrc.json");
  }
  const giPath = path.join(cwd, ".gitignore");
  if (appendLineIfMissing(giPath, ".receipts/")) {
    updatedFiles.push(".gitignore");
  }

  // 2. Claude Code hooks (.claude/settings.json)
  if (wantClaude) {
    const claudeSettings = path.join(cwd, ".claude", "settings.json");
    mergeJsonObject(claudeSettings, (cur) => {
      const hooks = (typeof cur.hooks === "object" && cur.hooks !== null
        ? { ...(cur.hooks as Record<string, unknown[]>) }
        : {}) as Record<string, unknown[]>;

      const ensureHookEntry = (eventName: string, matcher: string | undefined, subcmd: string) => {
        const list = Array.isArray(hooks[eventName]) ? [...hooks[eventName]!] : [];
        const cmd = buildHookCmd(subcmd);
        const already = JSON.stringify(list).includes(`hook ${subcmd}`);
        if (!already) {
          list.push(
            matcher
              ? { matcher, hooks: [{ type: "command", command: cmd }] }
              : { hooks: [{ type: "command", command: cmd }] },
          );
        }
        hooks[eventName] = list;
      };

      ensureHookEntry("PreToolUse", "Bash", "pre-tool");
      ensureHookEntry("PostToolUse", "Bash|Edit|Write|MultiEdit", "post-tool");
      ensureHookEntry("Stop", undefined, "stop");

      return { ...cur, hooks };
    });
    updatedFiles.push(".claude/settings.json");
  }

  // 3. Cursor rule (.cursor/rules/show-me-the-receipts.mdc)
  if (wantCursor) {
    const cursorRulePath = path.join(cwd, ".cursor", "rules", "show-me-the-receipts.mdc");
    fs.mkdirSync(path.dirname(cursorRulePath), { recursive: true });
    fs.writeFileSync(
      cursorRulePath,
      `---
description: Enforce proof-of-work receipts before claiming tasks or tests are done
globs: ["**/*"]
alwaysApply: true
---

# Show Me The Receipts Discipline

1. Never claim tests, build, or typecheck passed unless you executed them AFTER your latest edit via \`npx -y ${GITHUB_NPX_SPEC} run -- <cmd>\` (or local \`git-receipts run -- <cmd>\`).
2. Never pass \`--no-verify\`, \`HUSKY=0\`, \`|| true\`, \`it.skip\`, \`@ts-ignore\`, \`expect(true).toBe(true)\`, or empty \`catch {}\` blocks.
3. Lead with your conclusion, separate verified facts from unknowns, and cite real file paths + line numbers.
4. Before finalizing, verify with \`npx -y ${GITHUB_NPX_SPEC} audit --claim "<summary>"\`.
`,
      "utf8",
    );
    updatedFiles.push(".cursor/rules/show-me-the-receipts.mdc");
  }

  // 4. Codex / OpenCode / Generic AGENTS.md section
  if (wantCodex) {
    const agentsPath = path.join(cwd, "AGENTS.md");
    const block = `${AGENTS_MARKER_START}
## Verification & Proof-of-Work Discipline (Show Me The Receipts)

- Execute verification commands through \`npx -y ${GITHUB_NPX_SPEC} run -- <cmd>\` (or local \`git-receipts run -- <cmd>\`) so outputs and exit codes are logged in \`.receipts/ledger.jsonl\`.
- Never claim tests or builds pass without a post-edit exit-0 receipt. If checks could not run, explicitly state \`unverified\` / \`unknown\`.
- Never use \`--no-verify\`, \`HUSKY=0\`, \`|| true\`, skipped tests (\`.skip\`), tautological assertions (\`expect(true).toBe(true)\`), \`@ts-ignore\`, or empty \`catch {}\`.
- Audit before finishing: \`npx -y ${GITHUB_NPX_SPEC} audit --claim "<your final summary>"\`.
${AGENTS_MARKER_END}`;

    const existing = fs.existsSync(agentsPath) ? fs.readFileSync(agentsPath, "utf8") : "";
    let updated: string;
    const startIdx = existing.indexOf(AGENTS_MARKER_START);
    const endIdx = existing.indexOf(AGENTS_MARKER_END);
    if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
      updated = `${existing.slice(0, startIdx)}${block}${existing.slice(endIdx + AGENTS_MARKER_END.length)}`;
    } else if (existing.trim().length > 0) {
      const sep = existing.endsWith("\n") ? "\n" : "\n\n";
      updated = `${existing}${sep}${block}\n`;
    } else {
      updated = `# Agent Instructions\n\n${block}\n`;
    }
    fs.writeFileSync(agentsPath, updated, "utf8");
    updatedFiles.push("AGENTS.md");
  }

  // 5. Git pre-commit hook
  if (wantGit) {
    const gitHooksDir = path.join(cwd, ".git", "hooks");
    if (fs.existsSync(path.join(cwd, ".git"))) {
      fs.mkdirSync(gitHooksDir, { recursive: true });
      const hookPath = path.join(gitHooksDir, "pre-commit");
      if (fs.existsSync(hookPath)) {
        const cur = fs.readFileSync(hookPath, "utf8");
        if (!cur.includes("show-me-the-receipts")) {
          fs.writeFileSync(path.join(gitHooksDir, "pre-commit.pre-receipts.bak"), cur, "utf8");
          notes.push("Backed up existing pre-commit hook to .git/hooks/pre-commit.pre-receipts.bak");
        }
      }
      const script = `#!/bin/sh
# show-me-the-receipts pre-commit gate
if command -v git-receipts >/dev/null 2>&1; then
  exec git-receipts hook git-pre-commit
elif command -v receipts >/dev/null 2>&1; then
  exec receipts hook git-pre-commit
elif [ -x "./node_modules/.bin/git-receipts" ]; then
  exec ./node_modules/.bin/git-receipts hook git-pre-commit
elif [ -f "./hooks/cli.bundle.mjs" ] && grep -q '"git-receipts"' ./package.json 2>/dev/null; then
  exec node ./hooks/cli.bundle.mjs hook git-pre-commit
elif command -v npx >/dev/null 2>&1; then
  exec npx -y ${GITHUB_NPX_SPEC} hook git-pre-commit
fi
exit 0
`;
      fs.writeFileSync(hookPath, script, "utf8");
      try {
        fs.chmodSync(hookPath, 0o755);
      } catch {
        // ignore on Windows
      }
      updatedFiles.push(".git/hooks/pre-commit");
    } else {
      notes.push("Skipped .git/hooks/pre-commit because cwd is not a git repository.");
    }
  }

  // 6. GitHub Action workflow
  if (wantGithubAction) {
    const wfPath = path.join(cwd, ".github", "workflows", "receipts.yml");
    fs.mkdirSync(path.dirname(wfPath), { recursive: true });
    fs.writeFileSync(
      wfPath,
      `name: Show Me The Receipts

on:
  pull_request:
    types: [opened, synchronize, reopened, edited]

permissions:
  contents: read
  pull-requests: write
  security-events: write

jobs:
  receipts-audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Run Show Me The Receipts Audit
        uses: lohyeulam-stack/show-me-the-receipts@v2
        with:
          github-token: \${{ secrets.GITHUB_TOKEN }}
          fail-on: critical
          post-comment: "true"
`,
      "utf8",
    );
    updatedFiles.push(".github/workflows/receipts.yml");
  }

  // 7. MCP config (.mcp.json)
  if (wantMcp) {
    const mcpPath = path.join(cwd, ".mcp.json");
    mergeJsonObject(mcpPath, (cur) => {
      const servers = (typeof cur.mcpServers === "object" && cur.mcpServers !== null
        ? { ...(cur.mcpServers as Record<string, unknown>) }
        : {}) as Record<string, unknown>;
      servers["show-me-the-receipts"] = {
        command: "npx",
        args: ["-y", GITHUB_NPX_SPEC, "mcp"],
      };
      return { ...cur, mcpServers: servers };
    });
    updatedFiles.push(".mcp.json");
  }

  if (wantClaude || wantGit) {
    notes.push(
      `Tip: Install locally for <50ms hook latency: npm install -D ${GITHUB_NPX_SPEC}`,
    );
  }

  return { updatedFiles, notes };
}
