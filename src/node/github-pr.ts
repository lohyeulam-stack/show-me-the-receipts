import { audit } from "../core/audit.js";
import {
  buildLedgerFromGitHubChecks,
  parseGitHubPrRef,
  type GitHubCheckRunItem,
  type GitHubCommitStatusItem,
} from "../core/pr-url.js";
import type { LedgerEntry, ReceiptReport, ReceiptsConfig } from "../core/types.js";
import { loadConfig } from "./config.js";

export interface GitHubPrMeta {
  owner: string;
  repo: string;
  number: number;
  title: string;
  body: string;
  htmlUrl: string;
  state: string;
  author: string;
  headRef: string;
  headSha: string;
  baseRef: string;
}

export interface AuditGitHubPrResult {
  prMeta: GitHubPrMeta;
  diffText: string;
  report: ReceiptReport;
}

export interface FetchGitHubCheckLedgerOptions {
  apiBase?: string;
  owner: string;
  repo: string;
  headSha: string;
  token?: string;
  excludeCheckNames?: string[];
}

function buildGitHubHeaders(token: string, accept: string): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": "git-receipts/2.2.0",
    Accept: accept,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Fetches GitHub Check Runs (or legacy Commit Statuses when check runs are absent)
 * for a commit SHA and converts them into a hash-chained LedgerEntry array.
 */
export async function fetchGitHubCheckLedger(
  options: FetchGitHubCheckLedgerOptions,
): Promise<LedgerEntry[]> {
  const { owner, repo, headSha } = options;
  if (!headSha || !owner || !repo) return [];

  const apiBase = (options.apiBase ?? process.env.GITHUB_API_URL ?? "https://api.github.com").replace(
    /\/+$/,
    "",
  );
  const token = options.token ?? "";
  const headers = buildGitHubHeaders(token, "application/vnd.github+json");
  const excludeSet = new Set(
    (options.excludeCheckNames ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean),
  );

  let checkRuns: GitHubCheckRunItem[] = [];
  const checkRes = await fetch(
    `${apiBase}/repos/${owner}/${repo}/commits/${headSha}/check-runs?per_page=100`,
    { headers },
  ).catch(() => null);

  if (checkRes && checkRes.ok) {
    const checkJson = (await checkRes.json().catch(() => null)) as {
      check_runs?: GitHubCheckRunItem[];
    } | null;
    if (Array.isArray(checkJson?.check_runs)) {
      checkRuns = checkJson.check_runs.filter(
        (run) => !excludeSet.has((run?.name ?? "").trim().toLowerCase()),
      );
    }
  }

  let commitStatuses: GitHubCommitStatusItem[] = [];
  if (checkRuns.length === 0) {
    const statusRes = await fetch(`${apiBase}/repos/${owner}/${repo}/commits/${headSha}/status`, {
      headers,
    }).catch(() => null);
    if (statusRes && statusRes.ok) {
      const statusJson = (await statusRes.json().catch(() => null)) as {
        statuses?: GitHubCommitStatusItem[];
      } | null;
      if (Array.isArray(statusJson?.statuses)) {
        commitStatuses = statusJson.statuses.filter(
          (st) => !excludeSet.has((st?.context ?? "").trim().toLowerCase()),
        );
      }
    }
  }

  return buildLedgerFromGitHubChecks(checkRuns, commitStatuses);
}

export async function fetchAndAuditGitHubPr(
  prRefInput: string,
  options: {
    cwd?: string;
    token?: string;
    strict?: boolean;
    config?: ReceiptsConfig;
  } = {},
): Promise<AuditGitHubPrResult> {
  const parsed = parseGitHubPrRef(prRefInput);
  if (!parsed) {
    throw new Error(
      `Invalid GitHub PR reference "${prRefInput}". Expected https://github.com/owner/repo/pull/123 or owner/repo#123.`,
    );
  }

  const token = options.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? "";
  const apiBase = (process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/+$/, "");
  const prUrl = `${apiBase}/repos/${parsed.owner}/${parsed.repo}/pulls/${parsed.number}`;

  const metaRes = await fetch(prUrl, {
    headers: buildGitHubHeaders(token, "application/vnd.github+json"),
  });

  if (!metaRes.ok) {
    const errText = await metaRes.text().catch(() => "");
    if (metaRes.status === 404) {
      throw new Error(
        `GitHub PR not found or repository is private (${parsed.owner}/${parsed.repo}#${parsed.number}). Set GITHUB_TOKEN for private PRs.`,
      );
    }
    if (metaRes.status === 403) {
      throw new Error(
        `GitHub API rate limit or permission denied (${metaRes.status}). Set GITHUB_TOKEN to increase limits. ${errText.slice(0, 140)}`,
      );
    }
    throw new Error(`GitHub API error (${metaRes.status}): ${errText.slice(0, 200)}`);
  }

  const metaJson = (await metaRes.json()) as {
    title?: string;
    body?: string | null;
    html_url?: string;
    state?: string;
    user?: { login?: string };
    head?: { ref?: string; sha?: string };
    base?: { ref?: string };
  };

  const headSha = metaJson.head?.sha ?? "";
  const [diffRes, ledger] = await Promise.all([
    fetch(prUrl, {
      headers: buildGitHubHeaders(token, "application/vnd.github.v3.diff"),
    }),
    fetchGitHubCheckLedger({
      apiBase,
      owner: parsed.owner,
      repo: parsed.repo,
      headSha,
      token,
    }),
  ]);

  if (!diffRes.ok) {
    throw new Error(`Failed to fetch unified PR diff from GitHub (${diffRes.status}).`);
  }

  const diffText = await diffRes.text();

  const prMeta: GitHubPrMeta = {
    owner: parsed.owner,
    repo: parsed.repo,
    number: parsed.number,
    title: metaJson.title ?? "",
    body: metaJson.body ?? "",
    htmlUrl: metaJson.html_url ?? `https://github.com/${parsed.owner}/${parsed.repo}/pull/${parsed.number}`,
    state: metaJson.state ?? "open",
    author: metaJson.user?.login ?? "unknown",
    headRef: metaJson.head?.ref ?? "head",
    headSha: headSha || "HEAD",
    baseRef: metaJson.base?.ref ?? "main",
  };

  const config: ReceiptsConfig = options.config
    ? { ...options.config }
    : options.cwd
      ? loadConfig(options.cwd)
      : {};
  if (options.strict) {
    config.strictClaimMode = true;
  }

  const claimText = [prMeta.title, prMeta.body].filter(Boolean).join("\n\n");
  const report = audit({
    diffText,
    claimText: claimText || undefined,
    ledger,
    repoName: `${prMeta.owner}/${prMeta.repo}`,
    branch: prMeta.headRef,
    commitSha: prMeta.headSha.slice(0, 7),
    scope: `PR #${prMeta.number}`,
    config,
  });

  return { prMeta, diffText, report };
}
