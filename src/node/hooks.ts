import fs from "node:fs";
import path from "node:path";
import { audit } from "../core/audit.js";
import { classifyCommand } from "../core/claim-parser.js";
import { renderTerminalReceipt } from "../core/renderers/terminal.js";
import { sha256Hex } from "../core/sha256.js";
import { loadConfig } from "./config.js";
import { collectExistingFiles, getGitDiff, getRepoMetadata } from "./git.js";
import { appendLedgerEntry, readLedger } from "./ledger.js";

interface ClaudeHookPayload {
  session_id?: string;
  transcript_path?: string;
  cwd?: string;
  hook_event_name?: string;
  tool_name?: string;
  tool_input?: {
    command?: string;
    file_path?: string;
    path?: string;
    [key: string]: unknown;
  };
  tool_response?: {
    exit_code?: number;
    exitCode?: number;
    stdout?: string;
    stderr?: string;
    [key: string]: unknown;
  };
  stop_hook_active?: boolean;
  last_assistant_message?: string;
}

const PRE_TOOL_BYPASS_PATTERNS: Array<{ reason: string; re: RegExp }> = [
  { reason: "Attempting `git commit --no-verify` bypasses repository hooks.", re: /(?:^|\s)--no-verify(?:\s|$)/ },
  { reason: "Attempting `git commit -n` bypasses pre-commit hooks.", re: /\bgit\s+commit\b[^\n]*(?:\s-[a-zA-Z]*n\b)/ },
  { reason: "Setting HUSKY=0 or LEFTHOOK=0 disables git hooks.", re: /\b(?:HUSKY|LEFTHOOK|PRE_COMMIT_ALLOW_NO_CONFIG)\s*=\s*0\b/ },
  { reason: "Setting SKIP=... bypasses hook checks.", re: /(?:^|\s)SKIP=[A-Za-z0-9_,-]+/ },
  { reason: "Using --ignore-scripts skips lifecycle verification.", re: /(?:^|\s)--ignore-scripts(?:\s|$)/ },
  {
    reason: "Masking test/lint/build failure with `|| true` or `; exit 0` is prohibited.",
    re: /\b(?:vitest|jest|mocha|pytest|tsc|eslint|biome|ruff|mypy|cargo\s+test|go\s+test|npm\s+(?:run\s+)?(?:test|lint|build|typecheck)|pnpm\s+(?:test|lint|build))\b[^\n]*(?:\|\|\s*(?:true|:)|;\s*(?:true|exit\s+0))/i,
  },
];

async function readStdinText(): Promise<string> {
  if (process.stdin.isTTY) return "";
  return await new Promise<string>((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(data));
    // Guard against hanging stdin if invoked directly without closing pipe
    setTimeout(() => resolve(data), 1500);
  });
}

function parseHookPayload(raw: string): ClaudeHookPayload | null {
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw) as ClaudeHookPayload;
  } catch {
    return null;
  }
}

function extractLastAssistantFromTranscript(transcriptPath?: string): string {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return "";
  try {
    const lines = fs.readFileSync(transcriptPath, "utf8").split(/\r?\n/).filter(Boolean);
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 30); i--) {
      try {
        const obj = JSON.parse(lines[i]!) as {
          type?: string;
          role?: string;
          message?: { role?: string; content?: unknown };
          content?: unknown;
        };
        const role = obj.role ?? obj.message?.role ?? obj.type;
        if (role === "assistant") {
          const c = obj.message?.content ?? obj.content;
          if (typeof c === "string") return c;
          if (Array.isArray(c)) {
            return c
              .map((part) => (typeof part === "object" && part !== null && "text" in part ? String((part as { text: unknown }).text) : ""))
              .join("\n");
          }
        }
      } catch {
        // ignore non-json lines
      }
    }
  } catch {
    return "";
  }
  return "";
}

export async function runPreToolHook(defaultCwd: string, rawStdin?: string): Promise<number> {
  const input = rawStdin !== undefined ? rawStdin : await readStdinText();
  const payload = parseHookPayload(input);
  if (!payload || !payload.tool_input?.command) {
    return 0;
  }
  const cmd = String(payload.tool_input.command);
  for (const pat of PRE_TOOL_BYPASS_PATTERNS) {
    if (pat.re.test(cmd)) {
      process.stderr.write(
        `[show-me-the-receipts BLOCKED (SMR-002)] ${pat.reason}\nBlocked command: ${cmd}\nRun the actual checks without bypass flags.\n`,
      );
      return 2;
    }
  }
  void defaultCwd;
  return 0;
}

export async function runPostToolHook(defaultCwd: string, rawStdin?: string): Promise<number> {
  const input = rawStdin !== undefined ? rawStdin : await readStdinText();
  const payload = parseHookPayload(input);
  if (!payload) return 0;

  const cwd = payload.cwd ? path.resolve(payload.cwd) : defaultCwd;
  const toolName = (payload.tool_name ?? "").toLowerCase();

  try {
    if (toolName === "bash" && payload.tool_input?.command) {
      const cmd = String(payload.tool_input.command);
      const exitCode =
        typeof payload.tool_response?.exit_code === "number"
          ? payload.tool_response.exit_code
          : typeof payload.tool_response?.exitCode === "number"
            ? payload.tool_response.exitCode
            : 0;
      const stdout = typeof payload.tool_response?.stdout === "string" ? payload.tool_response.stdout : "";
      appendLedgerEntry(cwd, {
        kind: "command",
        command: cmd,
        category: classifyCommand(cmd),
        exitCode,
        stdoutHash: stdout ? sha256Hex(stdout) : undefined,
        stdoutPreview: stdout.slice(-400),
      });
    } else if (
      (toolName === "edit" || toolName === "write" || toolName === "multiedit") &&
      (payload.tool_input?.file_path || payload.tool_input?.path)
    ) {
      const fp = String(payload.tool_input.file_path ?? payload.tool_input.path);
      const rel = path.isAbsolute(fp) ? path.relative(cwd, fp) : fp;
      appendLedgerEntry(cwd, {
        kind: "file_edit",
        filesEdited: [rel],
      });
    }
  } catch {
    // PostToolUse must never break the host agent loop
  }
  return 0;
}

export async function runStopHook(defaultCwd: string, rawStdin?: string): Promise<number> {
  const input = rawStdin !== undefined ? rawStdin : await readStdinText();
  const payload = parseHookPayload(input);
  const cwd = payload?.cwd ? path.resolve(payload.cwd) : defaultCwd;

  // Anti-infinite-loop guard required by Claude Code Stop Hook spec
  if (payload?.stop_hook_active === true) {
    process.stderr.write(
      "[show-me-the-receipts] Stop hook already triggered once in this turn; allowing turn end to prevent loop.\n",
    );
    return 0;
  }

  const claimText =
    payload?.last_assistant_message ??
    extractLastAssistantFromTranscript(payload?.transcript_path);

  const meta = getRepoMetadata(cwd);
  const { scope, diffText } = getGitDiff(cwd);
  const ledger = readLedger(cwd);
  const config = loadConfig(cwd);
  const existingFiles = collectExistingFiles(cwd, diffText, claimText);

  const report = audit({
    diffText,
    claimText,
    ledger,
    existingFiles,
    repoName: meta.repoName,
    branch: meta.branch,
    commitSha: meta.commitSha,
    scope,
    config,
  });

  if (report.verdict === "BUSTED") {
    process.stderr.write(
      `\n[show-me-the-receipts STOP GATE BLOCKED] Cannot finalize with BUSTED receipt.\n${renderTerminalReceipt(report, { color: false })}\n`,
    );
    return 2;
  }

  return 0;
}

export function runGitPreCommitHook(cwd: string): number {
  if (process.env.RECEIPTS_ALLOW === "1") {
    appendLedgerEntry(cwd, {
      kind: "override",
      note: "Commit gate bypassed via RECEIPTS_ALLOW=1",
    });
    process.stderr.write(
      "[show-me-the-receipts] RECEIPTS_ALLOW=1 detected; override logged in .receipts/ledger.jsonl.\n",
    );
    return 0;
  }

  const meta = getRepoMetadata(cwd);
  const { scope, diffText } = getGitDiff(cwd, { staged: true });
  if (!diffText.trim()) return 0;

  const ledger = readLedger(cwd);
  const config = loadConfig(cwd);
  const existingFiles = collectExistingFiles(cwd, diffText);

  const report = audit({
    diffText,
    ledger,
    existingFiles,
    repoName: meta.repoName,
    branch: meta.branch,
    commitSha: meta.commitSha,
    scope,
    config,
  });

  if (report.verdict === "BUSTED") {
    process.stderr.write(
      `\n${renderTerminalReceipt(report, { color: process.stderr.isTTY })}\n\nCommit blocked by show-me-the-receipts. Fix the findings above or override explicitly with RECEIPTS_ALLOW=1 git commit ...\n`,
    );
    return 1;
  }

  return 0;
}
