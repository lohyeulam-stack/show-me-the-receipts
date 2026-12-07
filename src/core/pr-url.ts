import { buildLedger } from "./presets.js";
import type { CommandCategory, LedgerEntry } from "./types.js";

export interface GitHubPrRef {
  owner: string;
  repo: string;
  number: number;
}

export interface GitHubPrFileItem {
  filename: string;
  previous_filename?: string;
  status: string;
  patch?: string;
}

export interface GitHubCheckRunItem {
  name: string;
  status?: string | null;
  conclusion?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
}

export interface GitHubCommitStatusItem {
  context: string;
  state: string;
  description?: string | null;
  updated_at?: string | null;
}

/**
 * Parses a public GitHub PR URL or shorthand (`owner/repo#123`) into structured components.
 * Isomorphic (zero Node dependencies) for CLI, MCP, and Browser Playground.
 */
export function parseGitHubPrRef(input: string): GitHubPrRef | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Match full URL: https://github.com/owner/repo/pull/123[/files|/commits|?w=1|#issuecomment-...]
  const urlMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i,
  );
  if (urlMatch && urlMatch[1] && urlMatch[2] && urlMatch[3]) {
    const num = Number(urlMatch[3]);
    if (Number.isInteger(num) && num > 0) {
      return { owner: urlMatch[1], repo: urlMatch[2], number: num };
    }
  }

  // Match shorthand: owner/repo#123
  const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/);
  if (shortMatch && shortMatch[1] && shortMatch[2] && shortMatch[3]) {
    const num = Number(shortMatch[3]);
    if (Number.isInteger(num) && num > 0) {
      return { owner: shortMatch[1], repo: shortMatch[2], number: num };
    }
  }

  return null;
}

/**
 * Reconstructs standard unified git diff text from GitHub REST API `/pulls/{number}/files` JSON.
 */
export function reconstructDiffFromPrFiles(files: GitHubPrFileItem[]): string {
  const chunks: string[] = [];

  for (const file of files) {
    if (!file || !file.filename) continue;
    const newPath = file.filename.replace(/\\/g, "/");
    const oldPath = (file.previous_filename ?? file.filename).replace(/\\/g, "/");
    const status = (file.status ?? "modified").toLowerCase();

    const header: string[] = [`diff --git a/${oldPath} b/${newPath}`];

    if (status === "added") {
      header.push("new file mode 100644");
      header.push("--- /dev/null");
      header.push(`+++ b/${newPath}`);
    } else if (status === "removed" || status === "deleted") {
      header.push("deleted file mode 100644");
      header.push(`--- a/${oldPath}`);
      header.push("+++ /dev/null");
    } else if (status === "renamed" && oldPath !== newPath) {
      header.push(`rename from ${oldPath}`);
      header.push(`rename to ${newPath}`);
      header.push(`--- a/${oldPath}`);
      header.push(`+++ b/${newPath}`);
    } else {
      header.push(`--- a/${oldPath}`);
      header.push(`+++ b/${newPath}`);
    }

    if (typeof file.patch === "string" && file.patch.trim().length > 0) {
      header.push(file.patch.replace(/\r\n/g, "\n"));
    } else {
      header.push(`Binary files a/${oldPath} and b/${newPath} differ`);
    }

    chunks.push(header.join("\n"));
  }

  return chunks.join("\n");
}

/**
 * Classifies a GitHub Check Run or Commit Status name into a ledger CommandCategory.
 */
export function classifyGitHubCheckCategory(name: string): CommandCategory {
  const n = name.toLowerCase().trim();
  if (!n) return "other";

  if (
    /\b(tests?|testing|specs?|e2e|unit|integration|vitest|jest|mocha|pytest|playwright|cypress|rspec|phpunit|cargo[-_\s]?test|go[-_\s]?test|node\.js|bun|deno|workerd|coverage)\b/.test(
      n,
    )
  ) {
    return "test";
  }

  if (/\b(typecheck|type[-_\s]?check|types?|tsc|mypy|pyright|flow|sorbet)\b/.test(n)) {
    return "typecheck";
  }

  if (/\b(lint|linter|eslint|biome|ruff|flake8|pylint|prettier|format|autofix|clippy|oxlint|rubocop|codeql|analyze)\b/.test(n)) {
    return "lint";
  }

  if (/\b(build|compile|bundle|webpack|vite|rollup|esbuild|docker)\b/.test(n)) {
    return "build";
  }

  if (/\b(deploy|pages|publish|release|label|cla|license|codecov|size)\b/.test(n)) {
    return "other";
  }

  if (/\b(ci|verify|verification|checks?|suite|workflow|main|adapters)\b/.test(n)) {
    return "test";
  }

  return "other";
}

function computeCheckDurationMs(startedAt?: string | null, completedAt?: string | null): number {
  if (!startedAt || !completedAt) return 0;
  const start = Date.parse(startedAt);
  const end = Date.parse(completedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.round(end - start));
}

/**
 * Converts completed GitHub Check Runs (or legacy Commit Statuses) into a hash-chained LedgerEntry array
 * so remote PR audits reflect real CI execution evidence instead of defaulting to an empty ledger.
 */
export function buildLedgerFromGitHubChecks(
  checkRuns: GitHubCheckRunItem[],
  statuses: GitHubCommitStatusItem[] = [],
): LedgerEntry[] {
  const items: Array<{
    kind: "command";
    command: string;
    category: CommandCategory;
    exitCode: number;
    durationMs: number;
    note?: string;
    tsMs: number;
  }> = [];

  for (const run of checkRuns) {
    if (!run || !run.name) continue;
    if (run.status !== "completed") continue;
    const conclusion = (run.conclusion ?? "").toLowerCase();
    let exitCode: number | null = null;
    if (conclusion === "success") {
      exitCode = 0;
    } else if (conclusion === "failure" || conclusion === "timed_out" || conclusion === "action_required") {
      exitCode = 1;
    }
    if (exitCode === null) continue;

    const tsParsed = run.completed_at ? Date.parse(run.completed_at) : NaN;
    items.push({
      kind: "command",
      command: `gh-check: ${run.name}`,
      category: classifyGitHubCheckCategory(run.name),
      exitCode,
      durationMs: computeCheckDurationMs(run.started_at, run.completed_at),
      note: `GitHub Check (${conclusion})`,
      tsMs: Number.isFinite(tsParsed) ? tsParsed : 0,
    });
  }

  if (items.length === 0) {
    for (const status of statuses) {
      if (!status || !status.context) continue;
      const state = (status.state ?? "").toLowerCase();
      let exitCode: number | null = null;
      if (state === "success") {
        exitCode = 0;
      } else if (state === "failure" || state === "error") {
        exitCode = 1;
      }
      if (exitCode === null) continue;

      const tsParsed = status.updated_at ? Date.parse(status.updated_at) : NaN;
      items.push({
        kind: "command",
        command: `gh-status: ${status.context}`,
        category: classifyGitHubCheckCategory(status.context),
        exitCode,
        durationMs: 0,
        note: status.description ?? `GitHub Status (${state})`,
        tsMs: Number.isFinite(tsParsed) ? tsParsed : 0,
      });
    }
  }

  // Keep chronological completion order so latest check determines SMR-001 recency.
  items.sort((a, b) => a.tsMs - b.tsMs);

  return buildLedger(
    items.map(({ tsMs: _tsMs, ...rest }) => rest),
  );
}
