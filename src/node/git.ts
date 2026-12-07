import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseClaims } from "../core/claim-parser.js";
import { normalizePath, parseUnifiedDiff } from "../core/diff-parser.js";
import type { ExistingFileInfo } from "../core/types.js";

const EXEC_MAX_BUFFER = 16 * 1024 * 1024;

export function runGit(cwd: string, args: string[]): { ok: boolean; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: EXEC_MAX_BUFFER,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, stdout: stdout ?? "", stderr: "" };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? "git command failed",
    };
  }
}

export function isGitRepo(cwd: string): boolean {
  const res = runGit(cwd, ["rev-parse", "--is-inside-work-tree"]);
  return res.ok && res.stdout.trim() === "true";
}

export function getRepoMetadata(cwd: string): {
  repoName: string;
  branch: string;
  commitSha: string;
} {
  if (!isGitRepo(cwd)) {
    return {
      repoName: path.basename(path.resolve(cwd)) || "workspace",
      branch: "none",
      commitSha: "UNTRACKED",
    };
  }

  const topRes = runGit(cwd, ["rev-parse", "--show-toplevel"]);
  const remoteRes = runGit(cwd, ["config", "--get", "remote.origin.url"]);
  let repoName = path.basename(topRes.ok ? topRes.stdout.trim() : path.resolve(cwd));
  if (remoteRes.ok && remoteRes.stdout.trim()) {
    const url = remoteRes.stdout.trim().replace(/\.git$/, "");
    const m = url.match(/[:/]([^/:]+\/[^/]+)$/);
    if (m && m[1]) {
      repoName = m[1];
    }
  }

  const branchRes = runGit(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const branch = branchRes.ok && branchRes.stdout.trim() ? branchRes.stdout.trim() : "main";

  const shaRes = runGit(cwd, ["rev-parse", "--short", "HEAD"]);
  const commitSha = shaRes.ok && shaRes.stdout.trim() ? shaRes.stdout.trim() : "UNBORN";

  return { repoName, branch, commitSha };
}

export function hasHeadCommit(cwd: string): boolean {
  return runGit(cwd, ["rev-parse", "--verify", "HEAD"]).ok;
}

export function getGitDiff(
  cwd: string,
  options: { staged?: boolean; range?: string } = {},
): { scope: string; diffText: string } {
  if (!isGitRepo(cwd)) {
    return { scope: "no-git", diffText: "" };
  }

  if (options.range) {
    const res = runGit(cwd, ["diff", "--no-color", "--unified=3", options.range]);
    return { scope: options.range, diffText: res.stdout };
  }

  if (options.staged) {
    const res = runGit(cwd, ["diff", "--cached", "--no-color", "--unified=3"]);
    return { scope: "staged", diffText: res.stdout };
  }

  if (hasHeadCommit(cwd)) {
    const res = runGit(cwd, ["diff", "HEAD", "--no-color", "--unified=3"]);
    if (res.ok) {
      return { scope: "working-tree+staged", diffText: res.stdout };
    }
  }

  // Fallback for unborn HEAD (only staged + unstaged separately)
  const staged = runGit(cwd, ["diff", "--cached", "--no-color", "--unified=3"]).stdout;
  const unstaged = runGit(cwd, ["diff", "--no-color", "--unified=3"]).stdout;
  return { scope: "working-tree", diffText: [staged, unstaged].filter(Boolean).join("\n") };
}

function countFileLines(filePath: string): number | undefined {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return undefined;
    const content = fs.readFileSync(filePath, "utf8");
    if (!content) return 0;
    return content.replace(/\r\n/g, "\n").split("\n").length;
  } catch {
    return undefined;
  }
}

export function collectExistingFiles(
  cwd: string,
  diffText: string,
  claimText?: string,
): Record<string, ExistingFileInfo> {
  const result: Record<string, ExistingFileInfo> = {};
  const candidates = new Set<string>();

  for (const f of parseUnifiedDiff(diffText)) {
    if (f.path && f.path !== "unknown") candidates.add(f.path);
    if (f.oldPath && f.oldPath !== "unknown") candidates.add(f.oldPath);
  }

  if (claimText) {
    const parsed = parseClaims(claimText);
    for (const c of parsed.citations) {
      candidates.add(c.path);
    }
    for (const m of parsed.explicitlyModifiedFiles) {
      candidates.add(m);
    }
  }

  for (const rel of candidates) {
    const norm = normalizePath(rel);
    const abs = path.resolve(cwd, norm);
    // Prevent path traversal outside repo root if absolute path wasn't intended
    const exists = fs.existsSync(abs) && fs.statSync(abs).isFile();
    result[norm] = exists
      ? { exists: true, lineCount: countFileLines(abs) }
      : { exists: false };
  }

  return result;
}
