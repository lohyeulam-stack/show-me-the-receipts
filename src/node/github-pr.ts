import { audit } from "../core/audit.js";
import {
  buildLedgerFromGitHubChecks,
  parseGitHubPrRef,
  type GitHubCheckRunItem,
  type GitHubCommitStatusItem,
} from "../core/pr-url.js";
import type { ReceiptReport, ReceiptsConfig } from "../core/types.js";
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

  const baseHeaders: Record<string, string> = {
    "User-Agent": "git-receipts/2.2.0",
  };
  if (token) {
    baseHeaders.Authorization = `Bearer ${token}`;
  }

  const metaRes = await fetch(prUrl, {
    headers: {
      ...baseHeaders,
      Accept: "application/vnd.github+json",
    },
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
  const diffPromise = fetch(prUrl, {
    headers: {
      ...baseHeaders,
      Accept: "application/vnd.github.v3.diff",
    },
  });
  const checkRunsPromise = headSha
    ? fetch(`${apiBase}/repos/${parsed.owner}/${parsed.repo}/commits/${headSha}/check-runs?per_page=100`, {
        headers: {
          ...baseHeaders,
          Accept: "application/vnd.github+json",
        },
      }).catch(() => null)
    : Promise.resolve(null);

  const [diffRes, checkRunsRes] = await Promise.all([diffPromise, checkRunsPromise]);

  if (!diffRes.ok) {
    throw new Error(`Failed to fetch unified PR diff from GitHub (${diffRes.status}).`);
  }

  const diffText = await diffRes.text();

  let checkRuns: GitHubCheckRunItem[] = [];
  if (checkRunsRes && checkRunsRes.ok) {
    const checkJson = (await checkRunsRes.json().catch(() => null)) as {
      check_runs?: GitHubCheckRunItem[];
    } | null;
    if (Array.isArray(checkJson?.check_runs)) {
      checkRuns = checkJson.check_runs;
    }
  }

  let commitStatuses: GitHubCommitStatusItem[] = [];
  if (checkRuns.length === 0 && headSha) {
    const statusRes = await fetch(
      `${apiBase}/repos/${parsed.owner}/${parsed.repo}/commits/${headSha}/status`,
      {
        headers: {
          ...baseHeaders,
          Accept: "application/vnd.github+json",
        },
      },
    ).catch(() => null);
    if (statusRes && statusRes.ok) {
      const statusJson = (await statusRes.json().catch(() => null)) as {
        statuses?: GitHubCommitStatusItem[];
      } | null;
      if (Array.isArray(statusJson?.statuses)) {
        commitStatuses = statusJson.statuses;
      }
    }
  }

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
  const ledger = buildLedgerFromGitHubChecks(checkRuns, commitStatuses);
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
