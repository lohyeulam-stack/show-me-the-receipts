import type { DiffFile, DiffHunk, DiffLine, FileStatus } from "./types.js";

export function normalizePath(p: string): string {
  return p
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^a\//, "")
    .replace(/^b\//, "")
    .trim();
}

export function isTestFile(filePath: string): boolean {
  const p = normalizePath(filePath).toLowerCase();
  return (
    /(^|\/)(__tests__|tests|test|spec|specs|__mocks__|fixtures)\//.test(p) ||
    /\.(test|spec|e2e|cy)\.[cm]?[jt]sx?$/.test(p) ||
    /(^|\/)test_[^/]+\.py$/.test(p) ||
    /_test\.(py|go|rs|rb|ts|js)$/.test(p) ||
    /test\.java$/.test(p) ||
    /tests?\.cs$/.test(p)
  );
}

export function isSensitiveConfigFile(filePath: string): boolean {
  const p = normalizePath(filePath).toLowerCase();
  const base = p.split("/").pop() ?? p;
  if (p.startsWith(".github/workflows/")) return true;
  if (base.startsWith(".env")) return true;
  if (
    base === "package.json" ||
    base === "package-lock.json" ||
    base === "pnpm-lock.yaml" ||
    base === "yarn.lock" ||
    base === "pyproject.toml" ||
    base === "cargo.toml" ||
    base === "go.mod" ||
    base === "biome.json" ||
    base === ".receiptsrc.json" ||
    base === "jest.config.js" ||
    base === "jest.config.ts" ||
    base === "vitest.config.ts" ||
    base === "vitest.config.js" ||
    base === "pytest.ini" ||
    base === "ruff.toml"
  ) {
    return true;
  }
  if (/^tsconfig(\..+)?\.json$/.test(base)) return true;
  if (/^(\.eslintrc|eslint\.config)/.test(base)) return true;
  return false;
}

export function isDocumentationFile(filePath: string): boolean {
  const p = normalizePath(filePath).toLowerCase();
  return (
    /\.(md|mdx|txt|rst|adoc)$/.test(p) ||
    p.endsWith("/license") ||
    p === "license"
  );
}

export function isNonCodeAssetFile(filePath: string): boolean {
  const p = normalizePath(filePath).toLowerCase();
  return (
    /\.(svg|html|htm|css|scss|less|png|jpg|jpeg|gif|webp|ico|woff2?)$/.test(p) ||
    /\.(?:min|bundle)\.(?:js|mjs|cjs|css)$/.test(p) ||
    /(?:^|\/)(?:dist|build|out|\.next|\.nuxt)\/(?:assets|static|chunks)\/.*\.(?:js|mjs|cjs|css)$/.test(p)
  );
}

function unquoteGitPath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
  return trimmed;
}

function parseDiffGitHeader(line: string): { oldPath: string; newPath: string } | null {
  const rest = line.slice("diff --git ".length).trim();
  if (!rest) return null;

  if (rest.startsWith('"')) {
    const firstEnd = rest.indexOf('" ', 1);
    if (firstEnd > 0) {
      const oldRaw = unquoteGitPath(rest.slice(0, firstEnd + 1));
      const newRaw = unquoteGitPath(rest.slice(firstEnd + 2));
      return { oldPath: normalizePath(oldRaw), newPath: normalizePath(newRaw) };
    }
  }

  const bIdx = rest.indexOf(" b/");
  if (bIdx !== -1) {
    const oldRaw = rest.slice(0, bIdx);
    const newRaw = rest.slice(bIdx + 1);
    return { oldPath: normalizePath(oldRaw), newPath: normalizePath(newRaw) };
  }

  const parts = rest.split(/\s+/);
  if (parts.length >= 2) {
    return {
      oldPath: normalizePath(parts[0] ?? ""),
      newPath: normalizePath(parts.slice(1).join(" ")),
    };
  }
  return null;
}

function parseHunkHeader(line: string): {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
} | null {
  const m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
  if (!m) return null;
  return {
    oldStart: Number(m[1]),
    oldCount: m[2] !== undefined ? Number(m[2]) : 1,
    newStart: Number(m[3]),
    newCount: m[4] !== undefined ? Number(m[4]) : 1,
  };
}

function finalizeFile(file: DiffFile): DiffFile {
  const effectivePath =
    file.status === "deleted" ? file.oldPath : file.newPath || file.oldPath;
  file.path = normalizePath(effectivePath);
  file.isTest = isTestFile(file.path);
  file.isSensitiveConfig = isSensitiveConfigFile(file.path);
  return file;
}

export function parseUnifiedDiff(diffText: string): DiffFile[] {
  const normalized = diffText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalized.trim()) return [];

  const lines = normalized.split("\n");
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let currentHunk: DiffHunk | null = null;
  let oldCursor = 0;
  let newCursor = 0;

  const ensureSyntheticFile = () => {
    if (!current) {
      current = {
        oldPath: "unknown",
        newPath: "unknown",
        path: "unknown",
        status: "modified",
        isTest: false,
        isSensitiveConfig: false,
        isBinary: false,
        hunks: [],
        addedCount: 0,
        deletedCount: 0,
      };
    }
  };

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      if (current) {
        files.push(finalizeFile(current));
      }
      const parsed = parseDiffGitHeader(line);
      const oldPath = parsed?.oldPath ?? "unknown";
      const newPath = parsed?.newPath ?? oldPath;
      current = {
        oldPath,
        newPath,
        path: newPath,
        status: "modified",
        isTest: false,
        isSensitiveConfig: false,
        isBinary: false,
        hunks: [],
        addedCount: 0,
        deletedCount: 0,
      };
      currentHunk = null;
      continue;
    }

    if (!current && line.startsWith("--- ")) {
      ensureSyntheticFile();
    }
    if (!current) continue;

    if (line.startsWith("new file mode ")) {
      current.status = "added";
      continue;
    }
    if (line.startsWith("deleted file mode ")) {
      current.status = "deleted";
      continue;
    }
    if (line.startsWith("rename from ")) {
      current.status = "renamed";
      current.oldPath = normalizePath(unquoteGitPath(line.slice("rename from ".length)));
      continue;
    }
    if (line.startsWith("rename to ")) {
      current.status = "renamed";
      current.newPath = normalizePath(unquoteGitPath(line.slice("rename to ".length)));
      continue;
    }
    if (line.startsWith("Binary files ") || line === "GIT binary patch") {
      current.isBinary = true;
      current.status = "binary";
      continue;
    }
    if (line.startsWith("--- ") && !currentHunk) {
      const raw = line.slice(4).trim();
      if (raw === "/dev/null") {
        current.status = "added";
      } else {
        current.oldPath = normalizePath(unquoteGitPath(raw));
      }
      continue;
    }
    if (line.startsWith("+++ ") && !currentHunk) {
      const raw = line.slice(4).trim();
      if (raw === "/dev/null") {
        current.status = "deleted";
      } else {
        current.newPath = normalizePath(unquoteGitPath(raw));
      }
      continue;
    }

    if (line.startsWith("@@ ")) {
      const parsedHunk = parseHunkHeader(line);
      if (parsedHunk) {
        currentHunk = {
          header: line,
          oldStart: parsedHunk.oldStart,
          oldCount: parsedHunk.oldCount,
          newStart: parsedHunk.newStart,
          newCount: parsedHunk.newCount,
          lines: [],
        };
        current.hunks.push(currentHunk);
        oldCursor = parsedHunk.oldStart;
        newCursor = parsedHunk.newStart;
        continue;
      }
    }

    if (!currentHunk) continue;
    if (line === "\\ No newline at end of file") continue;

    let diffLine: DiffLine | null = null;
    if (line.startsWith("+")) {
      diffLine = {
        kind: "add",
        content: line.slice(1),
        oldLine: null,
        newLine: newCursor,
      };
      newCursor++;
      current.addedCount++;
    } else if (line.startsWith("-")) {
      diffLine = {
        kind: "del",
        content: line.slice(1),
        oldLine: oldCursor,
        newLine: null,
      };
      oldCursor++;
      current.deletedCount++;
    } else if (line.startsWith(" ") || line === "") {
      diffLine = {
        kind: "context",
        content: line.startsWith(" ") ? line.slice(1) : "",
        oldLine: oldCursor,
        newLine: newCursor,
      };
      oldCursor++;
      newCursor++;
    }

    if (diffLine) {
      currentHunk.lines.push(diffLine);
    }
  }

  if (current) {
    files.push(finalizeFile(current));
  }

  return files;
}

export function collectAddedLines(file: DiffFile): Array<{ line: number; content: string }> {
  const out: Array<{ line: number; content: string }> = [];
  for (const hunk of file.hunks) {
    for (const item of hunk.lines) {
      if (item.kind === "add" && item.newLine !== null) {
        out.push({ line: item.newLine, content: item.content });
      }
    }
  }
  return out;
}

export function collectDeletedLines(file: DiffFile): Array<{ line: number; content: string }> {
  const out: Array<{ line: number; content: string }> = [];
  for (const hunk of file.hunks) {
    for (const item of hunk.lines) {
      if (item.kind === "del" && item.oldLine !== null) {
        out.push({ line: item.oldLine, content: item.content });
      }
    }
  }
  return out;
}

export function inferStatusLabel(status: FileStatus): string {
  return status.toUpperCase();
}
