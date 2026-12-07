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
