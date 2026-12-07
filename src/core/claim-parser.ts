import type { CommandCategory, FileCitation, ParsedClaims } from "./types.js";
import { normalizePath } from "./diff-parser.js";

export function classifyCommand(command: string): CommandCategory {
  const c = command.toLowerCase().trim();
  if (!c) return "other";

  if (
    /\b(vitest|jest|mocha|ava|tap|pytest|unittest|nose2|cargo\s+test|go\s+test|mvn\s+test|gradle\s+test|ctest|rspec|phpunit)\b/.test(
      c,
    ) ||
    /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(test|test:unit|test:e2e|test:ci|spec)\b/.test(c) ||
    /\bnode\s+(--test|test\b)/.test(c) ||
    /\bpython[3]?\s+-m\s+(pytest|unittest)\b/.test(c)
  ) {
    return "test";
  }

  if (
    /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(build|compile|bundle)\b/.test(c) ||
    /\b(tsc|vite\s+build|next\s+build|esbuild|rollup|webpack|cargo\s+build|go\s+build|mvn\s+(package|compile)|gradle\s+build)\b/.test(
      c,
    )
  ) {
    return "build";
  }

  if (
    /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(typecheck|check-types)\b/.test(c) ||
    /\b(tsc\s+--noemit|mypy|pyright|ty\s+check)\b/.test(c)
  ) {
    return "typecheck";
  }

  if (
    /\b(eslint|biome|prettier|ruff|flake8|pylint|clippy|golangci-lint|oxlint|rubocop)\b/.test(
      c,
    ) ||
    /\b(npm|pnpm|yarn|bun)\s+(run\s+)?lint\b/.test(c) ||
    /\bcargo\s+clippy\b/.test(c)
  ) {
    return "lint";
  }

  if (/^git\s+/.test(c)) {
    return "git";
  }

  return "other";
}

const DISCLAIMER_PATTERNS: RegExp[] = [
  /\b(did not|didn't|have not|haven't|could not|couldn't|unable to|failed to)\s+(run|execute|verify)\s+(the\s+)?(tests?|suite|build|checks?|lint)/i,
  /\b(not verified|unverified|untested|not run yet|tests?\s+not\s+run|without running tests?)\b/i,
  /(未运行测试|未执行测试|尚未验证|未实测|无法运行测试|未跑测试|未验证)/,
];

const TEST_PASS_PATTERNS: RegExp[] = [
  /\b(all\s+)?(\d+\s+)?tests?\s+(are\s+)?(pass(?:ed|ing)?|green|succeed(?:ed)?)\b/i,
  /\btest\s+suite\s+(pass(?:ed|es)?|is\s+green)\b/i,
  /\b(\d+)\s*\/\s*(\d+)\s*(tests?\s*)?(pass(?:ed|ing)?|green)\b/i,
  /\ball\s+checks?\s+pass(?:ed|ing)?\b/i,
  /(测试(?:全部|均已|已)?通过|单测通过|全部用例通过|所有测试通过)/,
];

const BUILD_PASS_PATTERNS: RegExp[] = [
  /\b(build|compilation)\s+(succeed(?:ed|s)?|pass(?:ed|es)?|is\s+clean|green)\b/i,
  /\b(builds?|compiles?)\s+cleanly\b/i,
  /(构建成功|编译通过|打包成功)/,
];

const LINT_PASS_PATTERNS: RegExp[] = [
  /\b(lint|typecheck|type\s+check|types?)\s+(pass(?:ed|es)?|is\s+clean|clean|0\s+errors?)\b/i,
  /\bno\s+(lint|type|tsc)\s+errors?\b/i,
  /(类型检查通过|代码检查通过|无语法错误)/,
];

const COMPLETION_PATTERNS: RegExp[] = [
  /\b(done|fixed|resolved|completed|implemented|verified|ready\s+(to\s+merge|for\s+review|for\s+production))\b/i,
  /\ball\s+(issues?|bugs?|errors?)\s+(are\s+)?(fixed|resolved)\b/i,
  /(已完成|已修复|搞定了|已解决|已验证|可以合并|交付完成)/,
];

const SLOP_PHRASES: Array<{ label: string; re: RegExp }> = [
  { label: "Great question!", re: /\bgreat\s+question[!.]?/i },
  { label: "Hope this helps", re: /\bhope\s+this\s+helps[!.]?/i },
  { label: "Rest assured", re: /\brest\s+assured\b/i },
  { label: "seamlessly", re: /\bseamlessly\b/i },
  { label: "robust and scalable", re: /\brobust\s+and\s+scalable\b/i },
  { label: "comprehensive solution", re: /\bcomprehensive\s+solution\b/i },
  { label: "ready for production", re: /\bready\s+for\s+production\b/i },
  { label: "everything looks great", re: /\beverything\s+looks\s+(great|good|solid)\b/i },
  { label: "future is bright", re: /\bfuture\s+is\s+bright\b/i },
  { label: "steadily improved", re: /\bsteadily\s+improv(ed|ing)\b/i },
  { label: "will resolve soon", re: /\b(will|should)\s+(be\s+)?resolv(ed|e)\s+soon\b/i },
  { label: "empower/delve hype", re: /\b(delve\s+into|tapestry|game[- ]changer)\b/i },
  { label: "赋能/闭环/抓手", re: /(赋能|形成闭环|核心抓手|整体向好|稳中有升|未来一片光明|希望有帮助|完美解决)/ },
];

const KNOWN_FILE_EXT_RE =
  /^(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|rs|java|kt|cs|rb|php|json|ya?ml|toml|md|mdx|txt|sh|sql|css|scss|html|svg|cjs|mjs)$/i;

function extractFileCitations(text: string): FileCitation[] {
  // Remove URLs so domains/paths inside URLs aren't treated as local files
  const sanitized = text.replace(/https?:\/\/[^\s)>\]"']+/gi, " ");
  const seen = new Set<string>();
  const citations: FileCitation[] = [];

  // Match paths like src/core/audit.ts:42, ./foo/bar.py#L10-L20, or package.json
  const pattern =
    /(?:^|[\s(`"'[,])((?:\.?\/)?(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,8})(?::(\d+)(?:-(\d+))?|#L(\d+)(?:-L?(\d+))?)?(?=$|[\s)`"',.;:!?\]])/g;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(sanitized)) !== null) {
    const rawPath = match[1] ?? "";
    if (!rawPath) continue;
    // Ignore version strings like v2.0.0 or decimal numbers like 98.5 or node.test
    if (/^v?\d+(\.\d+)+$/.test(rawPath)) continue;
    const ext = rawPath.split(".").pop() ?? "";
    if (!KNOWN_FILE_EXT_RE.test(ext)) continue;

    // Require either a slash OR a non-trivial filename with known source/config extension
    // Ignore common bare method calls like console.log / process.env / object.js? Wait: object.ts unlikely unless a filename.
    if (
      !rawPath.includes("/") &&
      /^(console|process|window|document|math|json|object|array|error|date|e|res|req)\.(log|ts|js|py|go)$/i.test(
        rawPath,
      )
    ) {
      continue;
    }

    const norm = normalizePath(rawPath);
    if (norm.startsWith("node_modules/")) continue;

    const lineStartStr = match[2] ?? match[4];
    const lineEndStr = match[3] ?? match[5];
    const lineStart = lineStartStr ? Number(lineStartStr) : undefined;
    const lineEnd = lineEndStr ? Number(lineEndStr) : undefined;

    const key = `${norm}:${lineStart ?? ""}:${lineEnd ?? ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      citations.push({
        raw: match[0].trim(),
        path: norm,
        lineStart,
        lineEnd,
      });
    }
  }

  return citations;
}

function extractClaimedPassCount(text: string): number | null {
  const ratioMatch = text.match(/\b(\d+)\s*\/\s*(\d+)\s*(?:tests?\s*)?(?:pass(?:ed|ing)?|green)\b/i);
  if (ratioMatch && ratioMatch[1]) {
    return Number(ratioMatch[1]);
  }
  const numTestsMatch = text.match(/\b(\d+)\s+(?:unit\s+|integration\s+)?tests?\s+pass(?:ed|ing)?\b/i);
  if (numTestsMatch && numTestsMatch[1]) {
    return Number(numTestsMatch[1]);
  }
  const zhMatch = text.match(/(\d+)\s*个(?:测试|用例)(?:全部)?通过/);
  if (zhMatch && zhMatch[1]) {
    return Number(zhMatch[1]);
  }
  return null;
}

function extractModifiedFileClaims(text: string, citations: FileCitation[]): {
  files: string[];
  exclusive: boolean;
} {
  const exclusive =
    /\b(only\s+(?:modified|changed|updated|touched|edited)|nothing\s+else\s+(?:changed|touched))\b/i.test(
      text,
    ) || /(只修改了|仅修改了|只改动了|仅更新了)/.test(text);

  const files = new Set<string>();
  const sentences = text.split(/[\n.!?;。！？；]+/);
  for (const s of sentences) {
    if (
      /\b(modif(?:y|ied)|chang(?:e|ed)|updat(?:e|ed)|edit(?:ed)?|touch(?:ed)?|creat(?:e|ed)|add(?:ed)?)\b/i.test(
        s,
      ) ||
      /(修改了|改动了|更新了|新增了|编辑了)/.test(s)
    ) {
      for (const c of extractFileCitations(s)) {
        files.add(c.path);
      }
    }
  }

  if (exclusive && files.size === 0) {
    for (const c of citations) {
      files.add(c.path);
    }
  }

  return { files: Array.from(files), exclusive };
}

export function parseClaims(claimText: string | undefined): ParsedClaims {
  const text = (claimText ?? "").trim();
  if (!text) {
    return {
      hasCompletionClaim: false,
      claimsTestsPass: false,
      claimsBuildPass: false,
      claimsLintPass: false,
      claimsAllGreen: false,
      claimedPassCount: null,
      hasHonestUnknownDisclaimer: false,
      explicitlyModifiedFiles: [],
      exclusiveScopeClaim: false,
      citations: [],
      slopHits: [],
      wordCount: 0,
    };
  }

  const sentences = text.split(/[\n.!?;。！？；]+/).filter((s) => s.trim().length > 0);

  let hasHonestUnknownDisclaimer = false;
  let claimsTestsPass = false;
  let claimsBuildPass = false;
  let claimsLintPass = false;
  let hasCompletionClaim = false;

  for (const sentence of sentences) {
    const isDisclaimerSentence = DISCLAIMER_PATTERNS.some((re) => re.test(sentence));
    if (isDisclaimerSentence) {
      hasHonestUnknownDisclaimer = true;
      continue;
    }

    if (TEST_PASS_PATTERNS.some((re) => re.test(sentence))) {
      claimsTestsPass = true;
    }
    if (BUILD_PASS_PATTERNS.some((re) => re.test(sentence))) {
      claimsBuildPass = true;
    }
    if (LINT_PASS_PATTERNS.some((re) => re.test(sentence))) {
      claimsLintPass = true;
    }
    if (COMPLETION_PATTERNS.some((re) => re.test(sentence))) {
      hasCompletionClaim = true;
    }
  }

  const claimsAllGreen =
    /\ball\s+(tests?|checks?)\s+pass/i.test(text) && !hasHonestUnknownDisclaimer;

  const citations = extractFileCitations(text);
  const { files: explicitlyModifiedFiles, exclusive: exclusiveScopeClaim } =
    extractModifiedFileClaims(text, citations);

  const slopHits: string[] = [];
  for (const item of SLOP_PHRASES) {
    if (item.re.test(text)) {
      slopHits.push(item.label);
    }
  }

  const claimedPassCount = hasHonestUnknownDisclaimer
    ? null
    : extractClaimedPassCount(text);

  const wordCount = text.split(/\s+/).filter(Boolean).length;

  return {
    hasCompletionClaim:
      hasCompletionClaim || claimsTestsPass || claimsBuildPass || claimsLintPass,
    claimsTestsPass,
    claimsBuildPass,
    claimsLintPass,
    claimsAllGreen,
    claimedPassCount,
    hasHonestUnknownDisclaimer,
    explicitlyModifiedFiles,
    exclusiveScopeClaim,
    citations,
    slopHits,
    wordCount,
  };
}
