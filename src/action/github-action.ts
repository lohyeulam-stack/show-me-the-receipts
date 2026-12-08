import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { audit } from "../core/audit.js";
import { PR_COMMENT_MARKER, renderMarkdownReceipt } from "../core/renderers/markdown.js";
import { renderSarif } from "../core/renderers/sarif.js";
import { renderTerminalReceipt } from "../core/renderers/terminal.js";
import type { ReceiptReport } from "../core/types.js";
import { loadConfig } from "../node/config.js";
import { collectExistingFiles, getRepoMetadata } from "../node/git.js";
import { fetchGitHubCheckLedger } from "../node/github-pr.js";
import { readLedger } from "../node/ledger.js";

interface GitHubEventPayload {
  pull_request?: {
    number?: number;
    title?: string;
    body?: string | null;
    base?: { sha?: string; ref?: string };
    head?: { sha?: string; ref?: string };
  };
  repository?: {
    full_name?: string;
  };
}

function getInput(name: string, fallback = ""): string {
  const key = `INPUT_${name.replace(/[^A-Za-z0-9_]/g, "_").toUpperCase()}`;
  const alt = `INPUT_${name.toUpperCase()}`;
  return (process.env[key] ?? process.env[alt] ?? fallback).trim();
}

function setOutput(name: string, value: string): void {
  const outPath = process.env.GITHUB_OUTPUT;
  if (outPath) {
    fs.appendFileSync(outPath, `${name}=${value}\n`, "utf8");
  }
}

function appendStepSummary(md: string): void {
  const sumPath = process.env.GITHUB_STEP_SUMMARY;
  if (sumPath) {
    fs.appendFileSync(sumPath, `${md}\n\n`, "utf8");
  }
}

function getPrDiff(baseSha?: string, headSha?: string): { scope: string; diffText: string } {
  const cwd = process.cwd();
  try {
    if (baseSha && headSha) {
      const diffText = execFileSync(
        "git",
        ["diff", "--no-color", "--unified=3", `${baseSha}...${headSha}`],
        { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      );
      return { scope: `${baseSha.slice(0, 7)}..${headSha.slice(0, 7)}`, diffText };
    }
  } catch {
    // Fallback below if shallow clone lacks merge-base
  }

  try {
    if (baseSha && headSha) {
      const diffText = execFileSync(
        "git",
        ["diff", "--no-color", "--unified=3", baseSha, headSha],
        { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      );
      return { scope: `${baseSha.slice(0, 7)}..${headSha.slice(0, 7)}`, diffText };
    }
  } catch {
    // Fallback below
  }

  try {
    const diffText = execFileSync(
      "git",
      ["diff", "--no-color", "--unified=3", "HEAD~1", "HEAD"],
      { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
    );
    return { scope: "HEAD~1..HEAD", diffText };
  } catch {
    return { scope: "working-tree", diffText: "" };
  }
}

async function upsertPrComment(
  apiBase: string,
  repoFullName: string,
  prNumber: number,
  token: string,
  markdown: string,
): Promise<void> {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "show-me-the-receipts-action",
    "Content-Type": "application/json",
  };

  const listUrl = `${apiBase}/repos/${repoFullName}/issues/${prNumber}/comments?per_page=50`;
  const listRes = await fetch(listUrl, { headers });
  let existingId: number | null = null;
  if (listRes.ok) {
    const comments = (await listRes.json()) as Array<{ id: number; body?: string }>;
    const found = comments.find((c) => typeof c.body === "string" && c.body.includes(PR_COMMENT_MARKER));
    if (found) existingId = found.id;
  }

  if (existingId !== null) {
    const patchUrl = `${apiBase}/repos/${repoFullName}/issues/comments/${existingId}`;
    const patchRes = await fetch(patchUrl, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ body: markdown }),
    });
    if (!patchRes.ok) {
      console.warn(`Warning: Failed to update PR comment (${patchRes.status})`);
    }
  } else {
    const postUrl = `${apiBase}/repos/${repoFullName}/issues/${prNumber}/comments`;
    const postRes = await fetch(postUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({ body: markdown }),
    });
    if (!postRes.ok) {
      console.warn(`Warning: Failed to create PR comment (${postRes.status})`);
    }
  }
}

function shouldFail(report: ReceiptReport, failOn: string): boolean {
  if (failOn === "never") return false;
  if (failOn === "medium") return report.findings.some((f) => f.severity === "critical" || f.severity === "high" || f.severity === "medium") || report.verdict !== "VERIFIED";
  if (failOn === "high") return report.findings.some((f) => f.severity === "critical" || f.severity === "high") || report.verdict === "BUSTED";
  return report.verdict === "BUSTED";
}

async function runAction(): Promise<void> {
  const cwd = process.cwd();
  const token = getInput("github-token", process.env.GITHUB_TOKEN ?? "");
  const failOn = getInput("fail-on", "critical");
  const postComment = getInput("post-comment", "true") !== "false";
  const sarifOut = getInput("sarif-file", "");
  const strictClaimMode = getInput("strict-claim-mode", "false") === "true";

  let event: GitHubEventPayload = {};
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath && fs.existsSync(eventPath)) {
    try {
      event = JSON.parse(fs.readFileSync(eventPath, "utf8")) as GitHubEventPayload;
    } catch {
      event = {};
    }
  }

  const meta = getRepoMetadata(cwd);
  const repoFullName = event.repository?.full_name ?? process.env.GITHUB_REPOSITORY ?? meta.repoName;
  const prNumber = event.pull_request?.number;
  const claimParts = [event.pull_request?.title ?? "", event.pull_request?.body ?? ""].filter(Boolean);
  const claimText = claimParts.join("\n\n");

  const { scope, diffText } = getPrDiff(
    event.pull_request?.base?.sha,
    event.pull_request?.head?.sha,
  );

  let ledger = readLedger(cwd);
  const headSha = event.pull_request?.head?.sha;
  if (ledger.length === 0 && headSha && repoFullName.includes("/")) {
    const [owner, repo] = repoFullName.split("/", 2);
    if (owner && repo) {
      const apiBase = (process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/+$/, "");
      ledger = await fetchGitHubCheckLedger({
        apiBase,
        owner,
        repo,
        headSha,
        token,
        excludeCheckNames: [
          process.env.GITHUB_JOB ?? "",
          "receipts-audit",
          "Show Me The Receipts",
          "Run Show Me The Receipts Audit",
        ].filter(Boolean),
      });
    }
  }
  const config = loadConfig(cwd);
  if (strictClaimMode) config.strictClaimMode = true;
  const existingFiles = collectExistingFiles(cwd, diffText, claimText);

  const report = audit({
    diffText,
    claimText: claimText || undefined,
    ledger,
    existingFiles,
    repoName: repoFullName,
    branch: event.pull_request?.head?.ref ?? meta.branch,
    commitSha: event.pull_request?.head?.sha?.slice(0, 7) ?? meta.commitSha,
    scope,
    config,
  });

  console.log(renderTerminalReceipt(report, { color: false }));

  const markdown = renderMarkdownReceipt(report);
  appendStepSummary(markdown);

  if (sarifOut) {
    const absSarif = path.resolve(cwd, sarifOut);
    fs.mkdirSync(path.dirname(absSarif), { recursive: true });
    fs.writeFileSync(absSarif, renderSarif(report), "utf8");
    setOutput("sarif-file", sarifOut);
  }

  setOutput("verdict", report.verdict);
  setOutput("trust-score", String(report.trustScore));
  setOutput("findings-count", String(report.findings.length));
  setOutput("receipt-id", report.receiptId);

  if (postComment && token && prNumber && repoFullName.includes("/")) {
    const apiBase = process.env.GITHUB_API_URL ?? "https://api.github.com";
    await upsertPrComment(apiBase, repoFullName, prNumber, token, markdown);
  }

  if (shouldFail(report, failOn)) {
    console.error(`Show Me The Receipts failed gate (fail-on=${failOn}, verdict=${report.verdict}).`);
    process.exit(1);
  }
}

runAction().catch((err) => {
  console.error(err);
  process.exit(1);
});
