export type SourceLang =
  | "ts"
  | "js"
  | "python"
  | "go"
  | "rust"
  | "java"
  | "yaml"
  | "json"
  | "shell"
  | "markdown"
  | "other";

export interface LexedLine {
  raw: string;
  code: string;
  codeWithStrings: string;
  directiveComments: string[];
  allComments: string[];
  isPureComment: boolean;
  insideStringOrComment: boolean;
}

const DIRECTIVE_RE =
  /^\s*(?:\/\/|\/\*+|#)?\s*(?:@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable|biome-ignore|prettier-ignore|type:\s*ignore|noqa|pylint:\s*disable|nolint|#\s*\[allow\(|SuppressWarnings)/i;

export function detectLanguage(filePath: string): SourceLang {
  const p = filePath.toLowerCase();
  if (/\.(ts|tsx|mts|cts)$/.test(p)) return "ts";
  if (/\.(js|jsx|mjs|cjs)$/.test(p)) return "js";
  if (/\.py$/.test(p)) return "python";
  if (/\.go$/.test(p)) return "go";
  if (/\.rs$/.test(p)) return "rust";
  if (/\.(java|kt|cs)$/.test(p)) return "java";
  if (/\.(yml|yaml)$/.test(p)) return "yaml";
  if (/\.jsonc?$/.test(p)) return "json";
  if (/\.(sh|bash|zsh|ps1)$/.test(p)) return "shell";
  if (/\.(md|mdx|txt|rst)$/.test(p)) return "markdown";
  return "other";
}

function usesHashComments(lang: SourceLang): boolean {
  return lang === "python" || lang === "yaml" || lang === "shell";
}

function usesSlashComments(lang: SourceLang): boolean {
  return (
    lang === "ts" ||
    lang === "js" ||
    lang === "go" ||
    lang === "rust" ||
    lang === "java" ||
    lang === "json"
  );
}

function isRegexPrefixChar(ch: string): boolean {
  return (
    ch === "" ||
    ch === "=" ||
    ch === "(" ||
    ch === "[" ||
    ch === "," ||
    ch === ":" ||
    ch === ";" ||
    ch === "?" ||
    ch === "!" ||
    ch === "&" ||
    ch === "|" ||
    ch === "{"
  );
}

interface LexState {
  inBlockComment: boolean;
  inTemplate: boolean;
}

function lexLineStateful(line: string, lang: SourceLang, state: LexState): LexedLine {
  const raw = line;
  if (lang === "markdown") {
    return {
      raw,
      code: "",
      codeWithStrings: "",
      directiveComments: [],
      allComments: [line],
      isPureComment: true,
      insideStringOrComment: true,
    };
  }

  let code = "";
  let codeWithStrings = "";
  const directiveComments: string[] = [];
  const allComments: string[] = [];
  let i = 0;
  let lastSignificantChar = "";
  const startedInsideMultiline = state.inBlockComment || state.inTemplate;

  while (i < line.length) {
    if (state.inBlockComment) {
      const closeIdx = line.indexOf("*/", i);
      const comment = closeIdx === -1 ? line.slice(i) : line.slice(i, closeIdx + 2);
      allComments.push(comment);
      if (DIRECTIVE_RE.test(comment)) directiveComments.push(comment);
      if (closeIdx === -1) {
        i = line.length;
        break;
      }
      state.inBlockComment = false;
      i = closeIdx + 2;
      continue;
    }

    if (state.inTemplate) {
      let j = i;
      let closed = false;
      while (j < line.length) {
        const cur = line[j]!;
        if (cur === "\\") {
          j += 2;
          continue;
        }
        if (cur === "`") {
          j++;
          closed = true;
          state.inTemplate = false;
          break;
        }
        j++;
      }
      codeWithStrings += line.slice(i, j);
      if (closed) {
        code += "`";
        lastSignificantChar = "`";
      }
      i = j;
      continue;
    }

    const ch = line[i]!;
    const next = line[i + 1] ?? "";

    // String literals: '...', "..."
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let j = i + 1;
      while (j < line.length) {
        const cur = line[j]!;
        if (cur === "\\") {
          j += 2;
          continue;
        }
        if (cur === quote) {
          j++;
          break;
        }
        j++;
      }
      code += quote + quote;
      codeWithStrings += line.slice(i, j);
      lastSignificantChar = quote;
      i = j;
      continue;
    }

    // Template literal start `...
    if (ch === "`" && (lang === "ts" || lang === "js")) {
      state.inTemplate = true;
      code += "`";
      codeWithStrings += "`";
      let j = i + 1;
      while (j < line.length) {
        const cur = line[j]!;
        if (cur === "\\") {
          j += 2;
          continue;
        }
        if (cur === "`") {
          j++;
          state.inTemplate = false;
          code += "`";
          break;
        }
        j++;
      }
      codeWithStrings += line.slice(i + 1, j);
      lastSignificantChar = "`";
      i = j;
      continue;
    }

    // Slash line comment // ...
    if (usesSlashComments(lang) && ch === "/" && next === "/") {
      const comment = line.slice(i);
      allComments.push(comment);
      if (DIRECTIVE_RE.test(comment)) directiveComments.push(comment);
      break;
    }

    // Block comment /* ... */
    if (usesSlashComments(lang) && ch === "/" && next === "*") {
      const closeIdx = line.indexOf("*/", i + 2);
      const comment = closeIdx === -1 ? line.slice(i) : line.slice(i, closeIdx + 2);
      allComments.push(comment);
      if (DIRECTIVE_RE.test(comment)) directiveComments.push(comment);
      if (closeIdx === -1) {
        state.inBlockComment = true;
        break;
      }
      i = closeIdx + 2;
      continue;
    }

    // JS/TS RegExp literal /pattern/flags
    if (
      (lang === "ts" || lang === "js") &&
      ch === "/" &&
      next !== "/" &&
      next !== "*" &&
      isRegexPrefixChar(lastSignificantChar)
    ) {
      let j = i + 1;
      let inCharClass = false;
      let foundEnd = false;
      while (j < line.length) {
        const cur = line[j]!;
        if (cur === "\\") {
          j += 2;
          continue;
        }
        if (cur === "[") inCharClass = true;
        else if (cur === "]" && inCharClass) inCharClass = false;
        else if (cur === "/" && !inCharClass) {
          j++;
          while (j < line.length && /[gimsuy]/.test(line[j]!)) j++;
          foundEnd = true;
          break;
        }
        j++;
      }
      if (foundEnd) {
        code += "//";
        codeWithStrings += "//";
        lastSignificantChar = "/";
        i = j;
        continue;
      }
    }

    // Hash line comment # ...
    if (usesHashComments(lang) && ch === "#") {
      const comment = line.slice(i);
      allComments.push(comment);
      if (DIRECTIVE_RE.test(comment)) directiveComments.push(comment);
      break;
    }

    // Rust attribute #[allow(...)]
    if (lang === "rust" && ch === "#" && next === "[") {
      const endBracket = line.indexOf("]", i);
      if (endBracket !== -1) {
        const attr = line.slice(i, endBracket + 1);
        if (DIRECTIVE_RE.test(attr)) directiveComments.push(attr);
      }
    }

    code += ch;
    codeWithStrings += ch;
    if (!/\s/.test(ch)) {
      lastSignificantChar = ch;
    }
    i++;
  }

  const trimmedCode = code.trim();
  const isPureComment =
    (trimmedCode.length === 0 && allComments.length > 0) ||
    (startedInsideMultiline && trimmedCode === "" && !state.inTemplate && allComments.length > 0);

  return {
    raw,
    code,
    codeWithStrings,
    directiveComments,
    allComments,
    isPureComment,
    insideStringOrComment: startedInsideMultiline && code.replace(/`/g, "").trim().length === 0,
  };
}

/**
 * Strips non-directive comments, string literal payloads, and JS/TS regex literals
 * from a single line.
 */
export function lexLine(line: string, lang: SourceLang): LexedLine {
  return lexLineStateful(line, lang, { inBlockComment: false, inTemplate: false });
}

/**
 * Stateful multi-line lexer for added diff blocks so multi-line template strings (`...`)
 * and multi-line block comments stay masked across lines.
 */
export function lexAddedLines(
  lines: Array<{ line: number; content: string }>,
  lang: SourceLang,
): Array<{ line: number; content: string; lexed: LexedLine }> {
  const state: LexState = { inBlockComment: false, inTemplate: false };
  return lines.map((item) => ({
    line: item.line,
    content: item.content,
    lexed: lexLineStateful(item.content, lang, state),
  }));
}
