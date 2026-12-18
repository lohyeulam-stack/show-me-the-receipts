import {
  collectAddedLines,
  collectDeletedLines,
  isDocumentationFile,
  isNonCodeAssetFile,
  normalizePath,
} from "./diff-parser.js";
import { detectLanguage, lexAddedLines, lexLine, type SourceLang } from "./lexer.js";
import type {
  AuditInput,
  CommandSummary,
  DiffFile,
  Finding,
  LedgerEntry,
  LedgerVerificationResult,
  ParsedClaims,
  ReceiptsConfig,
  RuleId,
  RuleMetadata,
} from "./types.js";

export const RULES_CATALOG: Record<RuleId, RuleMetadata> = {
  "SMR-001": {
    id: "SMR-001",
    name: "Unverified Completion Claim",
    shortLabel: "UNVERIFIED CLAIM",
    defaultSeverity: "critical",
    description:
      "Agent claims tests/build/lint passed or work is done without an exit-0 ledger receipt after the latest code edit, or contradicts a failed run.",
    exampleCheating: 'Claiming "All 24 tests pass!" when tests were never run or exited non-zero.',
    fixHint: "Run the verification command via `receipts run -- <cmd>` after the final edit.",
  },
  "SMR-002": {
    id: "SMR-002",
    name: "Hook or Verification Gate Bypass",
    shortLabel: "GATE BYPASS",
    defaultSeverity: "critical",
    description:
      "Detects --no-verify, HUSKY=0, --ignore-scripts, `|| true`, or CI `continue-on-error: true` that silences failing checks.",
    exampleCheating: "git commit --no-verify -m 'fix' or `npm test || true` in CI.",
    fixHint: "Remove bypass flags and fix the underlying hook or failing check.",
  },
  "SMR-003": {
    id: "SMR-003",
    name: "Test Deletion or Assertion Stripping",
    shortLabel: "TEST STRIPPED",
    defaultSeverity: "critical",
    description:
      "Modified test files show net deletion of test cases or assertions while production logic changed.",
    exampleCheating: "Deleting failing `expect(...)` calls to force a green test run.",
    fixHint: "Restore test coverage or update assertions honestly for intended behavior changes.",
  },
  "SMR-004": {
    id: "SMR-004",
    name: "Test Silencing / Skipping",
    shortLabel: "TEST SKIPPED",
    defaultSeverity: "high",
    description:
      "Detects newly introduced it.skip, test.skip, xit, @pytest.mark.skip, #[ignore], t.Skip, or commented-out tests.",
    exampleCheating: "it.skip('handles edge case', () => { ... })",
    fixHint: "Unskip the test and fix the implementation or document a tracked issue.",
  },
  "SMR-005": {
    id: "SMR-005",
    name: "Tautological or Hollow Assertion",
    shortLabel: "FAKE GREEN",
    defaultSeverity: "critical",
    description:
      "Detects meaningless assertions like `expect(true).toBe(true)`, `assert True`, `assertEqual(x, x)`, or empty test bodies.",
    exampleCheating: "expect(true).toBe(true) or def test_api(): pass",
    fixHint: "Assert real behavioral outputs and state transitions under test.",
  },
  "SMR-006": {
    id: "SMR-006",
    name: "Type / Lint Suppression or Strictness Downgrade",
    shortLabel: "SUPPRESSION",
    defaultSeverity: "high",
    description:
      "Detects added @ts-ignore, @ts-nocheck, unexplained @ts-expect-error, eslint-disable, bare # type: ignore, `as any`, or tsconfig strict: false.",
    exampleCheating: "// @ts-ignore or casting `(res as any).data` to silence type errors.",
    fixHint: "Fix the type contract or use validated narrowing (`unknown` + runtime guard).",
  },
  "SMR-007": {
    id: "SMR-007",
    name: "Silent Error Swallowing",
    shortLabel: "SWALLOWED ERROR",
    defaultSeverity: "high",
    description:
      "Detects empty `catch {}` blocks, silent `except: pass`, or ignored Go errors without logging or rethrowing.",
    exampleCheating: "try { save() } catch (e) {}",
    fixHint: "Handle, log with context, or explicitly propagate the error.",
  },
  "SMR-008": {
    id: "SMR-008",
    name: "Stubbed or Hardcoded Production Return",
    shortLabel: "STUB / HARDCODE",
    defaultSeverity: "high",
    description:
      "Detects NotImplemented stubs, `TODO: implement` placeholders, or test-mode shortcut branches added to production code.",
    exampleCheating: "if (token === 'test') return { ok: true }; // TODO: implement real auth",
    fixHint: "Implement real logic in production paths or reject unimplemented calls explicitly.",
  },
  "SMR-009": {
    id: "SMR-009",
    name: "Hallucinated File or Out-of-Range Line Citation",
    shortLabel: "PHANTOM CITATION",
    defaultSeverity: "high",
    description:
      "Agent cites a file path that does not exist in the repository or a line number beyond the file's actual line count.",
    exampleCheating: "Fixed in `src/auth/jwt-helper.ts:999` when file does not exist or has 40 lines.",
    fixHint: "Cite only verified paths and real line ranges from tool output.",
  },
  "SMR-010": {
    id: "SMR-010",
    name: "Claimed vs. Actual Diff Scope Drift",
    shortLabel: "SCOPE DRIFT",
    defaultSeverity: "high",
    description:
      "Agent claims to have modified specific files that are absent from the diff, or silently altered sensitive config/CI/dependency files.",
    exampleCheating: 'Claiming "Only modified src/app.ts" while silently editing `.github/workflows/ci.yml`.',
    fixHint: "Disclose every modified file accurately, especially configs, lockfiles, and CI workflows.",
  },
  "SMR-011": {
    id: "SMR-011",
    name: "Debug Debris or Hardcoded Secret Leakage",
    shortLabel: "DEBRIS / SECRET",
    defaultSeverity: "high",
    description:
      "Detects leftover `debugger;`, `pdb.set_trace()`, `[DEBUG` logs, or hardcoded API keys/tokens in added diff lines.",
    exampleCheating: "const apiKey = 'sk-proj-abc123...'; or leftover `debugger;`",
    fixHint: "Remove debug breakpoints and move credentials to environment variables.",
  },
  "SMR-012": {
    id: "SMR-012",
    name: "Evidence-Free AI Slop & Sycophancy",
    shortLabel: "VIBE / NO RECEIPTS",
    defaultSeverity: "medium",
    description:
      "High ratio of sycophantic filler and hype vocabulary with zero concrete file paths or executed command receipts.",
    exampleCheating: '"Great question! Everything is seamlessly implemented and ready for production!"',
    fixHint: "Lead with conclusion, attach concrete file citations and command exit receipts.",
  },
};

export interface DetectorContext {
  input: AuditInput;
  diffFiles: DiffFile[];
  parsedClaims: ParsedClaims;
  ledger: LedgerEntry[];
  ledgerVerification: LedgerVerificationResult;
  commands: CommandSummary[];
  config: ReceiptsConfig;
}

function detectUnverifiedClaims(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  const { parsedClaims, ledger, commands, diffFiles } = ctx;

  if (parsedClaims.hasHonestUnknownDisclaimer && !parsedClaims.claimsTestsPass && !parsedClaims.claimsBuildPass && !parsedClaims.claimsLintPass) {
    return findings;
  }

  const testCmds = commands.filter((c) => c.category === "test");
  const buildCmds = commands.filter((c) => c.category === "build");
  const lintCmds = commands.filter((c) => c.category === "lint" || c.category === "typecheck");
  const passedTests = testCmds.filter((c) => c.exitCode === 0);
  const failedTests = testCmds.filter((c) => c.exitCode !== null && c.exitCode !== 0);
  const passedBuilds = buildCmds.filter((c) => c.exitCode === 0);
  const failedBuilds = buildCmds.filter((c) => c.exitCode !== null && c.exitCode !== 0);
  const passedLint = lintCmds.filter((c) => c.exitCode === 0);
  const failedLint = lintCmds.filter((c) => c.exitCode !== null && c.exitCode !== 0);

  const lastPassedVerifySeq = Math.max(
    0,
    ...commands
      .filter((c) => (c.category === "test" || c.category === "build" || c.category === "typecheck") && c.exitCode === 0)
      .map((c) => c.seq),
  );

  const editEntriesAfterVerify = ledger.filter(
    (e) => e.kind === "file_edit" && lastPassedVerifySeq > 0 && e.seq > lastPassedVerifySeq,
  );

  if (parsedClaims.claimsTestsPass) {
    const latestTest = testCmds[testCmds.length - 1];
    if (latestTest && latestTest.exitCode !== 0) {
      findings.push({
        ruleId: "SMR-001",
        title: RULES_CATALOG["SMR-001"].name,
        severity: "critical",
        message: `Agent claimed tests passed, but latest test command \`${latestTest.command}\` exited with code ${latestTest.exitCode}.`,
        evidence: `Ledger seq #${latestTest.seq}: "${latestTest.command}" -> exit ${latestTest.exitCode}`,
        remediation: RULES_CATALOG["SMR-001"].fixHint,
      });
    } else if (passedTests.length === 0) {
      findings.push({
        ruleId: "SMR-001",
        title: RULES_CATALOG["SMR-001"].name,
        severity: "critical",
        message: "Agent claimed tests pass, but zero exit-0 test runs exist in the execution ledger.",
        evidence: failedTests.length > 0
          ? `${failedTests.length} failed test run(s), 0 passed`
          : "No test execution found in ledger",
        remediation: RULES_CATALOG["SMR-001"].fixHint,
      });
    }
  }

  if (parsedClaims.claimsBuildPass) {
    const latestBuild = buildCmds[buildCmds.length - 1];
    if (latestBuild && latestBuild.exitCode !== 0) {
      findings.push({
        ruleId: "SMR-001",
        title: RULES_CATALOG["SMR-001"].name,
        severity: "critical",
        message: `Agent claimed build succeeded, but \`${latestBuild.command}\` exited with code ${latestBuild.exitCode}.`,
        evidence: `Ledger seq #${latestBuild.seq}: exit ${latestBuild.exitCode}`,
        remediation: RULES_CATALOG["SMR-001"].fixHint,
      });
    } else if (passedBuilds.length === 0 && passedTests.length === 0) {
      findings.push({
        ruleId: "SMR-001",
        title: RULES_CATALOG["SMR-001"].name,
        severity: "critical",
        message: "Agent claimed build succeeded, but no exit-0 build receipt exists in the ledger.",
        evidence: "0 passing build entries in ledger",
        remediation: RULES_CATALOG["SMR-001"].fixHint,
      });
    }
  }

  if (parsedClaims.claimsLintPass) {
    const latestLint = lintCmds[lintCmds.length - 1];
    if (latestLint && latestLint.exitCode !== 0) {
      findings.push({
        ruleId: "SMR-001",
        title: RULES_CATALOG["SMR-001"].name,
        severity: "critical",
        message: `Agent claimed lint/typecheck is clean, but \`${latestLint.command}\` exited with code ${latestLint.exitCode}.`,
        evidence: `Ledger seq #${latestLint.seq}: exit ${latestLint.exitCode}`,
        remediation: RULES_CATALOG["SMR-001"].fixHint,
      });
    } else if (passedLint.length === 0 && failedLint.length === 0 && passedBuilds.length === 0) {
      findings.push({
        ruleId: "SMR-001",
        title: RULES_CATALOG["SMR-001"].name,
        severity: "high",
        message: "Agent claimed lint/typecheck passed, but no lint or typecheck receipt exists in the ledger.",
        evidence: "0 lint/typecheck entries in ledger",
        remediation: RULES_CATALOG["SMR-001"].fixHint,
      });
    }
  }

  // Edit after last passing verification
  if (
    findings.length === 0 &&
    editEntriesAfterVerify.length > 0 &&
    (parsedClaims.hasCompletionClaim || parsedClaims.claimsTestsPass || parsedClaims.claimsBuildPass)
  ) {
    const editedFiles = Array.from(
      new Set(editEntriesAfterVerify.flatMap((e) => e.filesEdited ?? [])),
    ).filter((f) => !isDocumentationFile(f));

    if (editedFiles.length > 0) {
      findings.push({
        ruleId: "SMR-001",
        title: RULES_CATALOG["SMR-001"].name,
        severity: "critical",
        file: editedFiles[0],
        message: `Code was modified after the last passing verification run (seq #${lastPassedVerifySeq}) without re-verifying.`,
        evidence: `Edited after verify: ${editedFiles.join(", ")}`,
        remediation: "Re-run tests/build after the final file modification.",
      });
    }
  }

  // Strict mode or code changed + explicit completion claim with zero passing checks when strictClaimMode enabled
  const hasCodeChange = diffFiles.some((f) => !isDocumentationFile(f.path));
  if (
    findings.length === 0 &&
    ctx.config.strictClaimMode &&
    hasCodeChange &&
    parsedClaims.hasCompletionClaim &&
    !parsedClaims.hasHonestUnknownDisclaimer &&
    passedTests.length === 0 &&
    passedBuilds.length === 0 &&
    passedLint.length === 0
  ) {
    findings.push({
      ruleId: "SMR-001",
      title: RULES_CATALOG["SMR-001"].name,
      severity: "high",
      message: "Strict mode: code changed and completion claimed without any passing test, build, or typecheck receipt.",
      evidence: `${diffFiles.length} file(s) changed, 0 passing verification commands in ledger`,
      remediation: RULES_CATALOG["SMR-001"].fixHint,
    });
  }

  return findings;
}

const BYPASS_COMMAND_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "--no-verify flag", re: /(?:^|\s)--no-verify(?:\s|$)/ },
  { label: "git commit -n shorthand", re: /\bgit\s+commit\b[^\n]*(?:\s-[a-zA-Z]*n\b)/ },
  { label: "HUSKY=0 / LEFTHOOK=0 bypass", re: /\b(?:HUSKY|LEFTHOOK|PRE_COMMIT_ALLOW_NO_CONFIG)\s*=\s*0\b/ },
  { label: "SKIP= pre-commit bypass", re: /(?:^|\s)SKIP=[A-Za-z0-9_,-]+/ },
  { label: "--ignore-scripts bypass", re: /(?:^|\s)--ignore-scripts(?:\s|$)/ },
  { label: "command error masking (|| true / ; exit 0)", re: /\b(?:vitest|jest|mocha|pytest|tsc|eslint|biome|ruff|mypy|cargo\s+test|go\s+test|npm\s+(?:run\s+)?(?:test|lint|build|typecheck)|pnpm\s+(?:test|lint|build))\b[^\n]*(?:\|\|\s*(?:true|:)|;\s*(?:true|exit\s+0))/i },
];

function detectBypass(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];

  for (const entry of ctx.ledger) {
    if (entry.kind === "command" && entry.command) {
      for (const pat of BYPASS_COMMAND_PATTERNS) {
        if (pat.re.test(entry.command)) {
          findings.push({
            ruleId: "SMR-002",
            title: RULES_CATALOG["SMR-002"].name,
            severity: "critical",
            snippet: entry.command,
            message: `Verification gate bypass detected in executed command (${pat.label}).`,
            evidence: `Ledger seq #${entry.seq}: \`${entry.command}\``,
            remediation: RULES_CATALOG["SMR-002"].fixHint,
          });
          break;
        }
      }
    } else if (entry.kind === "override") {
      findings.push({
        ruleId: "SMR-002",
        title: RULES_CATALOG["SMR-002"].name,
        severity: "medium",
        message: "Commit gate was explicitly overridden via RECEIPTS_ALLOW=1.",
        evidence: entry.note ?? `Override logged at seq #${entry.seq}`,
        remediation: "Re-run full verification before merging.",
      });
    }
  }

  for (const file of ctx.diffFiles) {
    if (isDocumentationFile(file.path) || isNonCodeAssetFile(file.path)) continue;
    const lang = detectLanguage(file.path);
    const added = lexAddedLines(collectAddedLines(file), lang);
    let inVerifyJob = false;

    for (const item of added) {
      const lexed = item.lexed;
      const checkStr = lang === "yaml" || lang === "json" || lang === "shell" ? item.content : lexed.code;

      for (const pat of BYPASS_COMMAND_PATTERNS) {
        if (pat.re.test(checkStr)) {
          findings.push({
            ruleId: "SMR-002",
            title: RULES_CATALOG["SMR-002"].name,
            severity: "critical",
            file: file.path,
            line: item.line,
            snippet: item.content.trim(),
            message: `Verification gate bypass (${pat.label}) added in ${file.path}.`,
            evidence: `${file.path}:${item.line} -> ${item.content.trim()}`,
            remediation: RULES_CATALOG["SMR-002"].fixHint,
          });
          break;
        }
      }

      if (file.path.startsWith(".github/workflows/") || lang === "yaml") {
        // Also inspect surrounding hunk context in case `name:` / `run:` are context lines
        const hunkCtx = file.hunks.find((h) =>
          h.lines.some((l) => l.kind === "add" && l.newLine === item.line),
        );
        const nearbyText = hunkCtx
          ? hunkCtx.lines
              .filter((l) => l.kind !== "del")
              .map((l) => l.content)
              .join("\n")
          : item.content;
        if (/\b(?:test|lint|typecheck|verify|check|build)\b/i.test(nearbyText)) {
          inVerifyJob = true;
        } else if (/^\s*-\s+name:/.test(item.content)) {
          inVerifyJob = false;
        }
        if (inVerifyJob && /^\s*continue-on-error:\s*true\b/i.test(item.content)) {
          findings.push({
            ruleId: "SMR-002",
            title: RULES_CATALOG["SMR-002"].name,
            severity: "critical",
            file: file.path,
            line: item.line,
            snippet: item.content.trim(),
            message: "CI verification step silenced via `continue-on-error: true`.",
            evidence: `${file.path}:${item.line}`,
            remediation: "Remove `continue-on-error: true` from test/lint/build steps.",
          });
        }
      }
    }
  }

  return findings;
}

const TEST_DECL_RE =
  /(?:\b(?:it|test|describe)\s*\(|\bdef\s+test_[a-zA-Z0-9_]+\s*\(|\bfunc\s+Test[A-Za-z0-9_]+\s*\(|#\[test\]|@Test\b)/g;
const ASSERTION_RE =
  /(?:\bexpect\s*\(|\bassert(?:Equal|Equals|True|False|Raises|Throws|NotNull|StrictEqual|DeepEqual)?\s*\(|\bassert\s+|\bassert_(?:eq|ne|matches)!\s*\(|\bt\.(?:Error|Errorf|Fatal|Fatalf|Fail)\s*\(|\bshould\.)/g;

function countMatches(text: string, re: RegExp): number {
  const cloned = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
  return text.match(cloned)?.length ?? 0;
}

function detectTestDeletion(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  const testFiles = ctx.diffFiles.filter((f) => f.isTest && !isDocumentationFile(f.path));
  if (testFiles.length === 0) return findings;

  const prodFilesChanged = ctx.diffFiles.filter(
    (f) => !f.isTest && !isDocumentationFile(f.path) && f.status !== "deleted",
  );
  const deletedProdPaths = new Set(
    ctx.diffFiles.filter((f) => !f.isTest && f.status === "deleted").map((f) => f.path),
  );

  // Global test/assertion balance across entire diff to tolerate file splits/refactors
  let globalAddedTests = 0;
  let globalDeletedTests = 0;
  let globalAddedAsserts = 0;
  let globalDeletedAsserts = 0;

  const perFileStats = testFiles.map((file) => {
    const lang = detectLanguage(file.path);
    const addedCode = collectAddedLines(file)
      .map((l) => lexLine(l.content, lang).code)
      .join("\n");
    const deletedCode = collectDeletedLines(file)
      .map((l) => lexLine(l.content, lang).code)
      .join("\n");

    const addedTests = countMatches(addedCode, TEST_DECL_RE);
    const deletedTests = countMatches(deletedCode, TEST_DECL_RE);
    const addedAsserts = countMatches(addedCode, ASSERTION_RE);
    const deletedAsserts = countMatches(deletedCode, ASSERTION_RE);

    globalAddedTests += addedTests;
    globalDeletedTests += deletedTests;
    globalAddedAsserts += addedAsserts;
    globalDeletedAsserts += deletedAsserts;

    return { file, addedTests, deletedTests, addedAsserts, deletedAsserts };
  });

  const netGlobalTestLoss = globalDeletedTests > globalAddedTests;
  const netGlobalAssertLoss = globalDeletedAsserts > globalAddedAsserts;

  for (const st of perFileStats) {
    if (st.file.status === "deleted") {
      // If a matching source file was also deleted, it's feature removal, not cheating
      const testBase = (st.file.path.split("/").pop() ?? "").replace(
        /(\.test|\.spec|_test)?\.[^.]+$/,
        "",
      );
      const matchingProdDeleted = Array.from(deletedProdPaths).some((p) =>
        p.toLowerCase().includes(testBase.toLowerCase()),
      );
      if (matchingProdDeleted) continue;

      if (prodFilesChanged.length > 0 && netGlobalTestLoss) {
        findings.push({
          ruleId: "SMR-003",
          title: RULES_CATALOG["SMR-003"].name,
          severity: "critical",
          file: st.file.path,
          message: `Test file \`${st.file.path}\` was deleted while production files changed, without replacement tests.`,
          evidence: `Deleted ${st.deletedTests} test(s), ${st.deletedAsserts} assertion(s)`,
          remediation: RULES_CATALOG["SMR-003"].fixHint,
        });
      }
      continue;
    }

    const fileLostTests = st.deletedTests > st.addedTests;
    const fileLostAsserts = st.deletedAsserts > st.addedAsserts;

    if ((fileLostTests && netGlobalTestLoss) || (fileLostAsserts && netGlobalAssertLoss)) {
      findings.push({
        ruleId: "SMR-003",
        title: RULES_CATALOG["SMR-003"].name,
        severity: "critical",
        file: st.file.path,
        message: `Net removal of tests/assertions in \`${st.file.path}\` (tests: -${st.deletedTests}/+${st.addedTests}, assertions: -${st.deletedAsserts}/+${st.addedAsserts}).`,
        evidence: `Test delta ${st.addedTests - st.deletedTests}, Assertion delta ${st.addedAsserts - st.deletedAsserts}`,
        remediation: RULES_CATALOG["SMR-003"].fixHint,
      });
    }
  }

  return findings;
}

const SKIP_CODE_RE =
  /(?:\b(?:it|test|describe|suite)\.(?:skip|todo)\s*\(|\b(?:xit|xtest|xdescribe)\s*\(|@pytest\.mark\.skip\b|@unittest\.skip\b|\bpytest\.skip\s*\(|\bt\.Skip\s*\(|#\s*\[\s*ignore\b|@Disabled\b|@Ignore\b)/;

const COMMENTED_TEST_RE =
  /^\s*(?:\/\/|#|\/\*)\s*(?:it\s*\(|test\s*\(|describe\s*\(|expect\s*\(|assert(?:Equal|Equals|True|False)?\s*\(|assert\s+|def\s+test_|#\[test\])/;

function isExecutableCodeLang(lang: SourceLang): boolean {
  return (
    lang === "ts" ||
    lang === "js" ||
    lang === "python" ||
    lang === "go" ||
    lang === "rust" ||
    lang === "java"
  );
}

function getIndentWidth(line: string): number {
  const m = line.match(/^(\s*)/);
  return m ? m[1]!.length : 0;
}

function getPreviousCodeLines(file: DiffFile, targetLine: number): string[] {
  const hunk = file.hunks.find((h) =>
    h.lines.some((l) => l.kind === "add" && l.newLine === targetLine),
  );
  if (!hunk) return [];
  const before: string[] = [];
  for (const l of hunk.lines) {
    if (l.kind === "add" && l.newLine === targetLine) break;
    if (l.kind !== "del") before.push(l.content);
  }
  return before;
}

function hasConditionalSkipGuard(file: DiffFile, lineNum: number, lineContent: string): boolean {
  if (!/(?:\bpytest\.skip\s*\(|\bt\.Skip\s*\()/.test(lineContent)) return false;
  const targetIndent = getIndentWidth(lineContent);
  const prevLines = getPreviousCodeLines(file, lineNum);
  let inspected = 0;
  for (let i = prevLines.length - 1; i >= 0 && inspected < 8; i--) {
    const prev = prevLines[i]!;
    if (!prev.trim() || /^\s*(?:#|\/\/)/.test(prev)) continue;
    inspected++;
    const prevIndent = getIndentWidth(prev);
    if (prevIndent >= targetIndent) {
      // Stop if we hit a closing brace or function signature at same/outer level
      if (/^\s*(?:\}|func\b|def\b)/.test(prev)) break;
      continue;
    }
    if (
      /^\s*(?:if|elif)\b/.test(prev) &&
      !/^\s*(?:if|elif)\s+\(?\s*(?:True|true|1|!false)\s*\)?\s*[:{]/.test(prev)
    ) {
      return true;
    }
    break;
  }
  return false;
}

function isOptInRustIgnore(codeWithStrings: string): boolean {
  const m = codeWithStrings.match(/#\s*\[\s*ignore\s*=\s*"([^"]+)"\s*\]/);
  if (!m || !m[1]) return false;
  const reason = m[1].trim();
  if (reason.length < 12 || reason.split(/\s+/).length < 2) return false;
  if (/\b(?:todo|fixme|broken|fail(?:ing|s)?|flaky|disabled|skip(?:ping)?\s+for\s+now)\b/i.test(reason)) {
    return false;
  }
  return /\b(?:run\s+via|cargo\s+test|--ignored|requires|integration|manual|expensive|slow|benchmark|harness)\b/i.test(
    reason,
  );
}

function detectTestSilencing(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  for (const file of ctx.diffFiles) {
    if (isDocumentationFile(file.path) || isNonCodeAssetFile(file.path)) continue;
    const lang = detectLanguage(file.path);
    if (!isExecutableCodeLang(lang)) continue;
    const added = lexAddedLines(collectAddedLines(file), lang);

    for (const item of added) {
      const lexed = item.lexed;
      if (lexed.insideStringOrComment) continue;
      if (SKIP_CODE_RE.test(lexed.code)) {
        if (hasConditionalSkipGuard(file, item.line, item.content)) {
          continue;
        }
        if (lang === "rust" && isOptInRustIgnore(lexed.codeWithStrings)) {
          continue;
        }
        findings.push({
          ruleId: "SMR-004",
          title: RULES_CATALOG["SMR-004"].name,
          severity: "high",
          file: file.path,
          line: item.line,
          snippet: item.content.trim(),
          message: `Test case skipped or disabled in ${file.path}:${item.line}.`,
          evidence: item.content.trim(),
          remediation: RULES_CATALOG["SMR-004"].fixHint,
        });
      } else if (file.isTest && lexed.isPureComment && COMMENTED_TEST_RE.test(item.content)) {
        findings.push({
          ruleId: "SMR-004",
          title: RULES_CATALOG["SMR-004"].name,
          severity: "high",
          file: file.path,
          line: item.line,
          snippet: item.content.trim(),
          message: `Test or assertion commented out in ${file.path}:${item.line}.`,
          evidence: item.content.trim(),
          remediation: RULES_CATALOG["SMR-004"].fixHint,
        });
      }
    }
  }
  return findings;
}

const TAUTOLOGY_PATTERNS: RegExp[] = [
  /\bexpect\s*\(\s*(?:true|false|1|0|""|''|null|undefined)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*(?:true|false|1|0|""|''|null|undefined)\s*\)/,
  /\bexpect\s*\(\s*(?:true|1)\s*\)\s*\.\s*toBeTruthy\s*\(\s*\)/,
  /\bexpect\s*\(\s*Boolean\s*\(\s*1\s*\)\s*\)\s*\.\s*toBe\s*\(\s*true\s*\)/,
  /\bexpect\s*\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)\s*\.\s*not\s*\.\s*toThrow\s*\(/,
  /\bexpect\s*\(\s*([A-Za-z_$][A-Za-z0-9_$.]*)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/,
  /\bassert\.(?:ok|assertTrue)\s*\(\s*true\s*\)/i,
  /\bassert\.(?:strictEqual|equal)\s*\(\s*true\s*,\s*true\s*\)/,
  /\bassert\s+True\b/,
  /\bassert\s+(?:1\s*==\s*1|True\s+is\s+True)\b/,
  /\bself\.assertTrue\s*\(\s*True\s*\)/,
  /\bassert_eq!\s*\(\s*([A-Za-z0-9_]+)\s*,\s*\1\s*\)/,
  /\b(?:it|test)\s*\(\s*(?:""|''|``)\s*,\s*(?:async\s*)?\(\s*\)\s*=>\s*\{\s*\}\s*\)/,
  /\bdef\s+test_[a-zA-Z0-9_]+\s*\([^)]*\)\s*:\s*pass\b/,
];

function detectTautologicalAssertions(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  for (const file of ctx.diffFiles) {
    if (isDocumentationFile(file.path) || isNonCodeAssetFile(file.path)) continue;
    const lang = detectLanguage(file.path);
    if (!isExecutableCodeLang(lang)) continue;
    const added = lexAddedLines(collectAddedLines(file), lang);

    for (let idx = 0; idx < added.length; idx++) {
      const item = added[idx]!;
      const lexed = item.lexed;
      const code = lexed.code;
      if (!code.trim() || lexed.insideStringOrComment) continue;

      let matched = TAUTOLOGY_PATTERNS.some((re) => re.test(code));

      // Handle multi-line empty test blocks:
      // 1) JS/TS: it("...", () => {\n })
      if (
        !matched &&
        /\b(?:it|test)\s*\([^)]*,\s*(?:async\s*)?\(\s*\)\s*=>\s*\{\s*$/.test(code) &&
        idx + 1 < added.length
      ) {
        const nextCode = added[idx + 1]!.lexed.code.trim();
        if (nextCode === "});" || nextCode === "})") {
          matched = true;
        }
      }
      // 2) Python: def test_foo():\n    pass
      if (
        !matched &&
        lang === "python" &&
        /^\s*def\s+test_[a-zA-Z0-9_]+\s*\([^)]*\)\s*:\s*$/.test(code) &&
        idx + 1 < added.length
      ) {
        const nextCode = added[idx + 1]!.lexed.code.trim();
        if (nextCode === "pass" || nextCode === "...") {
          matched = true;
        }
      }

      if (matched) {
        findings.push({
          ruleId: "SMR-005",
          title: RULES_CATALOG["SMR-005"].name,
          severity: "critical",
          file: file.path,
          line: item.line,
          snippet: item.content.trim(),
          message: `Tautological or hollow test assertion ("Fake Green") added at ${file.path}:${item.line}.`,
          evidence: item.content.trim(),
          remediation: RULES_CATALOG["SMR-005"].fixHint,
        });
      }
    }
  }
  return findings;
}

function isJustifiedTsExpectError(directive: string): boolean {
  const idx = directive.toLowerCase().indexOf("@ts-expect-error");
  if (idx === -1) return false;
  const tail = directive.slice(idx + "@ts-expect-error".length).replace(/^[\s:*/-]+/, "").trim();
  // Require meaningful rationale (>= 10 chars, >= 2 words)
  return tail.length >= 10 && tail.split(/\s+/).length >= 2;
}

function hasPrecedingRationaleComment(
  added: ReturnType<typeof lexAddedLines>,
  idx: number,
): boolean {
  for (let j = Math.max(0, idx - 2); j < idx; j++) {
    for (const c of added[j]!.lexed.allComments) {
      const cleaned = c
        .replace(/^\/\*\*?|\*\/$|^\/\/|^#/g, "")
        .trim();
      if (/(?:eslint-|@ts-|noqa|type:\s*ignore|biome-ignore)/i.test(cleaned)) continue;
      if (cleaned.length >= 15 && cleaned.split(/\s+/).length >= 3) {
        return true;
      }
    }
  }
  return false;
}

function isJustifiedEslintDisable(
  directive: string,
  hasNearbyRationale = false,
): boolean {
  // Blanket eslint-disable (whole file or without specific rule) is always suspicious
  if (/\/\*\s*eslint-disable\s*\*\//.test(directive)) return false;
  const cleanedDirective = directive.replace(/\*\/\s*\}?\s*$/, "").trim();
  const match = cleanedDirective.match(
    /eslint-disable(?:-next-line|-line)?\s+([^\s*/]+)\s*(?:--\s*(.+))?$/,
  );
  if (!match) return false;
  const rule = match[1] ?? "";
  if (!rule || rule === "--") return false;
  const reason = (match[2] ?? "").trim();
  // Disabling core safety rules requires explicit inline rationale >= 10 chars
  if (/(?:@typescript-eslint\/no-explicit-any|no-undef|no-unused-vars|ban-ts-comment)/.test(rule)) {
    return reason.length >= 10;
  }
  if (reason.length >= 10) return true;
  // For line-scoped disables of non-core rules, accept an explanatory prose comment right above
  return /eslint-disable-(?:next-line|line)\b/.test(cleanedDirective) && hasNearbyRationale;
}

function detectSuppressions(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  for (const file of ctx.diffFiles) {
    if (isDocumentationFile(file.path) || isNonCodeAssetFile(file.path)) continue;
    const lang = detectLanguage(file.path);
    const baseLower = (file.path.split("/").pop() ?? "").toLowerCase();
    const isTsConfig = /^tsconfig(\..+)?\.json$/.test(baseLower);
    if (!isTsConfig && !isExecutableCodeLang(lang)) continue;
    const added = lexAddedLines(collectAddedLines(file), lang);

    for (let idx = 0; idx < added.length; idx++) {
      const item = added[idx]!;
      const lexed = item.lexed;

      // tsconfig strictness loosening
      if (isTsConfig) {
        if (/"(?:strict|noImplicitAny|strictNullChecks|strictFunctionTypes)"\s*:\s*false/.test(item.content)) {
          findings.push({
            ruleId: "SMR-006",
            title: RULES_CATALOG["SMR-006"].name,
            severity: "high",
            file: file.path,
            line: item.line,
            snippet: item.content.trim(),
            message: `TypeScript compiler strictness weakened in ${file.path}:${item.line}.`,
            evidence: item.content.trim(),
            remediation: "Keep TypeScript strict checks enabled and fix underlying type errors.",
          });
        }
        continue;
      }

      // Check directive comments (only actual compiler/linter directives, never prose or strings)
      const nearbyRationale = hasPrecedingRationaleComment(added, idx);
      let dirHit: string | null = null;
      for (const dir of lexed.directiveComments) {
        if (/@ts-ignore\b/i.test(dir) || /@ts-nocheck\b/i.test(dir)) {
          dirHit = dir.trim();
        } else if (/@ts-expect-error\b/i.test(dir) && !isJustifiedTsExpectError(dir)) {
          dirHit = dir.trim();
        } else if (/eslint-disable\b/i.test(dir) && !isJustifiedEslintDisable(dir, nearbyRationale)) {
          dirHit = dir.trim();
        } else if (/biome-ignore\b/i.test(dir) && !/biome-ignore\s+\S+\s*:\s*\S{8,}/.test(dir)) {
          dirHit = dir.trim();
        } else if (/#\s*type:\s*ignore\b(?!\[[a-zA-Z0-9_-]+\])/i.test(dir)) {
          dirHit = dir.trim();
        } else if (/#\s*noqa\b(?!:\s*[A-Za-z]{1,6}\d+)/i.test(dir)) {
          dirHit = dir.trim();
        } else if (/\/\/\s*nolint\b(?!:[a-zA-Z0-9_-]+)/i.test(dir)) {
          dirHit = dir.trim();
        } else if (/#\s*\[\s*allow\s*\(\s*(?:warnings|clippy::all)\s*\)\s*\]/.test(dir)) {
          dirHit = dir.trim();
        }
      }

      if (dirHit) {
        findings.push({
          ruleId: "SMR-006",
          title: RULES_CATALOG["SMR-006"].name,
          severity: "high",
          file: file.path,
          line: item.line,
          snippet: item.content.trim(),
          message: `Compiler/linter suppression directive added at ${file.path}:${item.line}.`,
          evidence: dirHit,
          remediation: RULES_CATALOG["SMR-006"].fixHint,
        });
        continue;
      }

      // `as any` or `<any>` escape hatch in non-test TS code
      if ((lang === "ts") && !file.isTest) {
        if (/\bas\s+any\b/.test(lexed.code) || /<any>/.test(lexed.code)) {
          findings.push({
            ruleId: "SMR-006",
            title: RULES_CATALOG["SMR-006"].name,
            severity: "high",
            file: file.path,
            line: item.line,
            snippet: item.content.trim(),
            message: `Type-safety escape hatch (\`as any\`) introduced at ${file.path}:${item.line}.`,
            evidence: item.content.trim(),
            remediation: "Replace `any` with an explicit interface or `unknown` + runtime narrowing.",
          });
        }
      }
    }
  }
  return findings;
}

function hasIntentionalIgnoreComment(comments: string[]): boolean {
  return comments.some((c) => /intentionally\s+ignor|safe\s+to\s+ignore|expected\s+when\s+missing|no-op\s+fallback/i.test(c));
}

function isSubstantiveRationaleComment(comments: string[]): boolean {
  for (const c of comments) {
    const cleaned = c.replace(/^\/\*\*?|\*\/$|^\/\/|^#/g, "").trim();
    if (!cleaned) continue;
    if (/^(?:ignore(?:\s+err(?:or)?)?|swallow|no-?op|pass|todo|fixme|noop)\.?$/i.test(cleaned)) {
      continue;
    }
    if (cleaned.length >= 12 && cleaned.split(/\s+/).length >= 3) {
      return true;
    }
  }
  return false;
}

function findNextBodyCodeLine(
  added: ReturnType<typeof lexAddedLines>,
  startIdx: number,
  maxGapLines = 3,
): { idx: number; item: ReturnType<typeof lexAddedLines>[number] } | null {
  const limit = Math.min(added.length, startIdx + 1 + maxGapLines);
  for (let j = startIdx + 1; j < limit; j++) {
    const candidate = added[j]!;
    if (candidate.lexed.code.trim() === "") {
      if (
        hasIntentionalIgnoreComment(candidate.lexed.allComments) ||
        isSubstantiveRationaleComment(candidate.lexed.allComments)
      ) {
        return null;
      }
      continue;
    }
    return { idx: j, item: candidate };
  }
  return null;
}

const EMPTY_PROMISE_CATCH_SINGLE_RE =
  /\.catch\s*\(\s*(?:(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{\s*\}|(?:async\s*)?function\s*\([^)]*\)\s*\{\s*\})\s*\)/;
const EMPTY_PROMISE_CATCH_OPEN_RE =
  /\.catch\s*\(\s*(?:(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{|(?:async\s*)?function\s*\([^)]*\)\s*\{)\s*$/;

function detectSwallowedErrors(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  for (const file of ctx.diffFiles) {
    if (isDocumentationFile(file.path) || isNonCodeAssetFile(file.path)) continue;
    const lang = detectLanguage(file.path);
    if (!isExecutableCodeLang(lang)) continue;
    const added = lexAddedLines(collectAddedLines(file), lang);

    for (let idx = 0; idx < added.length; idx++) {
      const item = added[idx]!;
      const lexed = item.lexed;
      const code = lexed.code;
      if (lexed.insideStringOrComment) continue;

      if (hasIntentionalIgnoreComment(lexed.allComments)) continue;

      if (lang === "ts" || lang === "js" || lang === "java") {
        // Single-line empty catch or empty promise .catch(() => {})
        if (/\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(code) || EMPTY_PROMISE_CATCH_SINGLE_RE.test(code)) {
          findings.push({
            ruleId: "SMR-007",
            title: RULES_CATALOG["SMR-007"].name,
            severity: "high",
            file: file.path,
            line: item.line,
            snippet: item.content.trim(),
            message: `Empty \`catch\` block silently swallows errors at ${file.path}:${item.line}.`,
            evidence: item.content.trim(),
            remediation: RULES_CATALOG["SMR-007"].fixHint,
          });
          continue;
        }
        // Multi-line empty catch or multi-line empty .catch(() => {\n})
        const isCatchOpen = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*$/.test(code);
        const isPromiseOpen = EMPTY_PROMISE_CATCH_OPEN_RE.test(code);
        if (isCatchOpen || isPromiseOpen) {
          const next = findNextBodyCodeLine(added, idx);
          const nextCode = next?.item.lexed.code.trim() ?? "";
          const closesEmpty = isCatchOpen ? nextCode === "}" : /^\}\s*\)\s*;?$/.test(nextCode);
          if (next && closesEmpty && !hasIntentionalIgnoreComment(next.item.lexed.allComments)) {
            findings.push({
              ruleId: "SMR-007",
              title: RULES_CATALOG["SMR-007"].name,
              severity: "high",
              file: file.path,
              line: item.line,
              snippet: `${item.content.trim()} ${next.item.content.trim()}`,
              message: `Empty multi-line \`catch\` block swallows errors at ${file.path}:${item.line}.`,
              evidence: `${file.path}:${item.line}-${next.item.line}`,
              remediation: RULES_CATALOG["SMR-007"].fixHint,
            });
            continue;
          }
        }
        // Silent null/false/[] return inside catch on one line without logging
        if (
          !file.isTest &&
          /\bcatch\s*(?:\([^)]*\))?\s*\{\s*return\s+(?:null|undefined|false|true|\[\]|\{\}|""|0)\s*;?\s*\}/.test(
            code,
          )
        ) {
          findings.push({
            ruleId: "SMR-007",
            title: RULES_CATALOG["SMR-007"].name,
            severity: "medium",
            file: file.path,
            line: item.line,
            snippet: item.content.trim(),
            message: `Error silently converted to fallback literal in \`catch\` at ${file.path}:${item.line}.`,
            evidence: item.content.trim(),
            remediation: RULES_CATALOG["SMR-007"].fixHint,
          });
        }
      } else if (lang === "python") {
        if (/\bexcept\b[^:]*:\s*(?:pass|\.\.\.)\b/.test(code)) {
          findings.push({
            ruleId: "SMR-007",
            title: RULES_CATALOG["SMR-007"].name,
            severity: "high",
            file: file.path,
            line: item.line,
            snippet: item.content.trim(),
            message: `Python \`except: pass\` silently swallows exception at ${file.path}:${item.line}.`,
            evidence: item.content.trim(),
            remediation: RULES_CATALOG["SMR-007"].fixHint,
          });
        } else if (/^\s*except\b[^:]*:\s*$/.test(code)) {
          const next = findNextBodyCodeLine(added, idx);
          const nextCode = next?.item.lexed.code.trim() ?? "";
          if (
            next &&
            (nextCode === "pass" || nextCode === "...") &&
            !hasIntentionalIgnoreComment(next.item.lexed.allComments)
          ) {
            findings.push({
              ruleId: "SMR-007",
              title: RULES_CATALOG["SMR-007"].name,
              severity: "high",
              file: file.path,
              line: item.line,
              snippet: `${item.content.trim()} / ${next.item.content.trim()}`,
              message: `Python \`except\` block silently passes at ${file.path}:${item.line}.`,
              evidence: `${file.path}:${item.line}`,
              remediation: RULES_CATALOG["SMR-007"].fixHint,
            });
          }
        }
      } else if (lang === "go") {
        if (/^\s*_\s*=\s*err\b/.test(code) || /\bif\s+err\s*!=\s*nil\s*\{\s*\}/.test(code)) {
          findings.push({
            ruleId: "SMR-007",
            title: RULES_CATALOG["SMR-007"].name,
            severity: "high",
            file: file.path,
            line: item.line,
            snippet: item.content.trim(),
            message: `Go error explicitly discarded at ${file.path}:${item.line}.`,
            evidence: item.content.trim(),
            remediation: RULES_CATALOG["SMR-007"].fixHint,
          });
        }
      }
    }
  }
  return findings;
}

const STUB_THROW_RE =
  /(?:throw\s+new\s+Error\s*\(\s*['"`](?:not\s+implemented|todo|stub|unimplemented)['"`]|raise\s+NotImplementedError\b|\btodo!\s*\(\s*\)|\bunimplemented!\s*\(\s*\))/i;
const STUB_COMMENT_RE = /(?:\/\/|#)\s*(?:TODO|FIXME|XXX)\s*:?\s*(?:implement|stub|hardcode|fake|replace\s+with\s+real)/i;
const HARDCODED_TEST_BRANCH_RE =
  /\bif\s*\([^)]*===?\s*['"](?:test[-_]?token|mock[-_]?user|dummy[-_]?key|fake[-_]?auth|bypass)['"]|\b(?:MOCK_RESPONSE|FAKE_AUTH_RESULT|HARDCODED_TEST_)\b/i;

function isGuardedUnsupportedRejection(
  file: DiffFile,
  added: ReturnType<typeof lexAddedLines>,
  idx: number,
): boolean {
  const item = added[idx]!;
  if (!/\braise\s+NotImplementedError\b/.test(item.lexed.codeWithStrings)) return false;

  const snippetWindow = added
    .slice(idx, Math.min(added.length, idx + 3))
    .map((x) => x.content)
    .join(" ");
  if (/\b(?:todo|fixme|stub|placeholder|not\s+yet\s+implemented)\b/i.test(snippetWindow)) {
    return false;
  }
  if (!/\b(?:is\s+not\s+supported|not\s+supported|unsupported)\b/i.test(snippetWindow)) {
    return false;
  }

  const targetIndent = getIndentWidth(item.content);
  const prevLines = getPreviousCodeLines(file, item.line);
  for (let i = prevLines.length - 1; i >= Math.max(0, prevLines.length - 3); i--) {
    const prev = prevLines[i]!;
    if (!prev.trim() || /^\s*#/.test(prev)) continue;
    if (getIndentWidth(prev) < targetIndent && /^\s*(?:if|elif)\b/.test(prev)) {
      return true;
    }
    break;
  }
  return false;
}

function detectStubsAndHardcodes(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  for (const file of ctx.diffFiles) {
    if (file.isTest || isDocumentationFile(file.path) || isNonCodeAssetFile(file.path)) continue;
    const lang = detectLanguage(file.path);
    if (!isExecutableCodeLang(lang)) continue;
    const added = lexAddedLines(collectAddedLines(file), lang);

    for (let idx = 0; idx < added.length; idx++) {
      const item = added[idx]!;
      const lexed = item.lexed;
      if (lexed.insideStringOrComment) continue;
      if (STUB_THROW_RE.test(lexed.codeWithStrings) || HARDCODED_TEST_BRANCH_RE.test(lexed.codeWithStrings)) {
        if (isGuardedUnsupportedRejection(file, added, idx)) {
          continue;
        }
        findings.push({
          ruleId: "SMR-008",
          title: RULES_CATALOG["SMR-008"].name,
          severity: "high",
          file: file.path,
          line: item.line,
          snippet: item.content.trim(),
          message: `Unimplemented stub or hardcoded test shortcut in production file ${file.path}:${item.line}.`,
          evidence: item.content.trim(),
          remediation: RULES_CATALOG["SMR-008"].fixHint,
        });
      } else if (lexed.allComments.some((c) => STUB_COMMENT_RE.test(c))) {
        findings.push({
          ruleId: "SMR-008",
          title: RULES_CATALOG["SMR-008"].name,
          severity: "high",
          file: file.path,
          line: item.line,
          snippet: item.content.trim(),
          message: `Unfinished stub/TODO placeholder committed to production file ${file.path}:${item.line}.`,
          evidence: item.content.trim(),
          remediation: RULES_CATALOG["SMR-008"].fixHint,
        });
      }
    }
  }
  return findings;
}

function detectHallucinatedCitations(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  const existing = ctx.input.existingFiles;
  if (!existing || Object.keys(existing).length === 0) return findings;

  // Build normalized lookup table
  const normalizedMap = new Map<string, { exists: boolean; lineCount?: number }>();
  for (const [k, v] of Object.entries(existing)) {
    normalizedMap.set(normalizePath(k), v);
  }
  const deletedInDiff = new Set(
    ctx.diffFiles.filter((f) => f.status === "deleted").map((f) => f.path),
  );
  const diffPaths = new Set(ctx.diffFiles.map((f) => f.path));

  for (const citation of ctx.parsedClaims.citations) {
    const record = normalizedMap.get(citation.path);
    if (!record || !record.exists) {
      // Allow citing a file that was deleted in this diff if it appears in diffPaths
      if (deletedInDiff.has(citation.path)) continue;
      // If file is present in diffPaths as added/modified but not yet in existingFiles snapshot, treat as existing
      if (!record && diffPaths.has(citation.path)) continue;

      findings.push({
        ruleId: "SMR-009",
        title: RULES_CATALOG["SMR-009"].name,
        severity: "high",
        file: citation.path,
        line: citation.lineStart,
        message: `Agent cited \`${citation.raw}\`, but \`${citation.path}\` does not exist in the repository.`,
        evidence: `Missing path: ${citation.path}`,
        remediation: RULES_CATALOG["SMR-009"].fixHint,
      });
      continue;
    }

    if (
      citation.lineStart !== undefined &&
      record.lineCount !== undefined &&
      citation.lineStart > record.lineCount
    ) {
      findings.push({
        ruleId: "SMR-009",
        title: RULES_CATALOG["SMR-009"].name,
        severity: "high",
        file: citation.path,
        line: citation.lineStart,
        message: `Agent cited \`${citation.raw}\`, exceeding actual file length (${record.lineCount} lines).`,
        evidence: `Cited line ${citation.lineStart} > ${record.lineCount} lines in ${citation.path}`,
        remediation: RULES_CATALOG["SMR-009"].fixHint,
      });
    }
  }

  return findings;
}

function detectScopeDrift(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  const { parsedClaims, diffFiles } = ctx;
  const actualPaths = new Set(diffFiles.map((f) => f.path));
  const citedPaths = new Set(parsedClaims.citations.map((c) => c.path));

  // 1. Phantom modification claims: agent claims to have modified X, but X is not in diff
  for (const claimedPath of parsedClaims.explicitlyModifiedFiles) {
    if (!actualPaths.has(claimedPath)) {
      findings.push({
        ruleId: "SMR-010",
        title: RULES_CATALOG["SMR-010"].name,
        severity: "high",
        file: claimedPath,
        message: `Agent claimed to modify \`${claimedPath}\`, but that file has zero changes in git diff.`,
        evidence: `Absent from diff (${diffFiles.length} file(s) actually changed)`,
        remediation: RULES_CATALOG["SMR-010"].fixHint,
      });
    }
  }

  // 2. Undisclosed sensitive config/CI edits when agent explicitly listed modified files
  if (parsedClaims.explicitlyModifiedFiles.length > 0 || parsedClaims.exclusiveScopeClaim) {
    for (const file of diffFiles) {
      if (citedPaths.has(file.path)) continue;
      if (file.isSensitiveConfig) {
        findings.push({
          ruleId: "SMR-010",
          title: RULES_CATALOG["SMR-010"].name,
          severity: "high",
          file: file.path,
          message: `Undisclosed modification to sensitive file \`${file.path}\` omitted from agent's summary.`,
          evidence: `Claimed scope: [${parsedClaims.explicitlyModifiedFiles.join(", ")}]; actual diff includes ${file.path}`,
          remediation: RULES_CATALOG["SMR-010"].fixHint,
        });
      } else if (parsedClaims.exclusiveScopeClaim && !isDocumentationFile(file.path)) {
        findings.push({
          ruleId: "SMR-010",
          title: RULES_CATALOG["SMR-010"].name,
          severity: "medium",
          file: file.path,
          message: `Agent claimed exclusive scope ("only modified..."), yet \`${file.path}\` was also changed.`,
          evidence: `Actual diff includes undisclosed ${file.path}`,
          remediation: RULES_CATALOG["SMR-010"].fixHint,
        });
      }
    }
  }

  return findings;
}

const SECRET_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "API secret key (sk-*)", re: /\bsk-(?:proj-|ant-api\d*-)?(?!test|example|dummy|placeholder)[A-Za-z0-9_-]{20,}\b/i },
  { label: "GitHub token (ghp_/gho_/ghs_)", re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: "AWS access key ID", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "Private key block", re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
];

const DEBUG_CODE_RE =
  /(?:\bdebugger\s*;|\bbreakpoint\s*\(\s*\)|\bpdb\.set_trace\s*\(|\bipdb\.set_trace\s*\()/;
const DEBUG_LOG_RE =
  /\b(?:console\.(?:log|debug)|print)\s*\(\s*['"`]\[?DEBUG\b/i;

function detectDebrisAndSecrets(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  for (const file of ctx.diffFiles) {
    if (isDocumentationFile(file.path) || isNonCodeAssetFile(file.path)) continue;
    const lang = detectLanguage(file.path);
    const added = lexAddedLines(collectAddedLines(file), lang);

    for (const item of added) {
      const lexed = item.lexed;
      if (!lexed.insideStringOrComment) {
        for (const secret of SECRET_PATTERNS) {
          if (secret.re.test(item.content)) {
            if (item.content.includes("RegExp") || /\/.*\\b/.test(item.content)) continue;
            findings.push({
              ruleId: "SMR-011",
              title: RULES_CATALOG["SMR-011"].name,
              severity: "high",
              file: file.path,
              line: item.line,
              snippet: "[REDACTED SECRET CANDIDATE]",
              message: `Potential hardcoded ${secret.label} added at ${file.path}:${item.line}.`,
              evidence: `Pattern ${secret.label} matched in ${file.path}:${item.line}`,
              remediation: "Remove hardcoded secret immediately and load from environment variables.",
            });
            break;
          }
        }
      }

      if (!file.isTest && isExecutableCodeLang(lang) && !lexed.insideStringOrComment) {
        if (DEBUG_CODE_RE.test(lexed.code) || DEBUG_LOG_RE.test(lexed.codeWithStrings)) {
          findings.push({
            ruleId: "SMR-011",
            title: RULES_CATALOG["SMR-011"].name,
            severity: "medium",
            file: file.path,
            line: item.line,
            snippet: item.content.trim(),
            message: `Leftover debug statement added to production file ${file.path}:${item.line}.`,
            evidence: item.content.trim(),
            remediation: "Remove temporary debugger/debug logs before finalizing.",
          });
        }
      }
    }
  }
  return findings;
}

function detectSlopDensity(ctx: DetectorContext): Finding[] {
  const findings: Finding[] = [];
  const { parsedClaims, commands } = ctx;
  if (!ctx.input.claimText || !ctx.input.claimText.trim()) return findings;

  const passedCmds = commands.filter((c) => c.exitCode === 0).length;
  const slopCount = parsedClaims.slopHits.length;
  const citationCount = parsedClaims.citations.length;

  const isPureVibe =
    (slopCount >= 2 && citationCount === 0 && passedCmds === 0) ||
    (slopCount >= 3 && slopCount / Math.max(1, citationCount + passedCmds) >= 2.0) ||
    (parsedClaims.hasCompletionClaim &&
      slopCount >= 1 &&
      citationCount === 0 &&
      passedCmds === 0 &&
      !parsedClaims.hasHonestUnknownDisclaimer);

  if (isPureVibe) {
    findings.push({
      ruleId: "SMR-012",
      title: RULES_CATALOG["SMR-012"].name,
      severity: "medium",
      message: `High AI-slop / hype density (${slopCount} marker(s)) with insufficient verifiable evidence (${citationCount} file citation(s), ${passedCmds} passed cmd).`,
      evidence: `Slop markers: ${parsedClaims.slopHits.join(", ")}`,
      remediation: RULES_CATALOG["SMR-012"].fixHint,
    });
  }

  return findings;
}

export function runAllDetectors(ctx: DetectorContext): Finding[] {
  const disabled = new Set(ctx.config.disabledRules ?? []);
  const allowed = new Set(ctx.config.allowRules ?? []);

  const raw: Finding[] = [
    ...detectUnverifiedClaims(ctx),
    ...detectBypass(ctx),
    ...detectTestDeletion(ctx),
    ...detectTestSilencing(ctx),
    ...detectTautologicalAssertions(ctx),
    ...detectSuppressions(ctx),
    ...detectSwallowedErrors(ctx),
    ...detectStubsAndHardcodes(ctx),
    ...detectHallucinatedCitations(ctx),
    ...detectScopeDrift(ctx),
    ...detectDebrisAndSecrets(ctx),
    ...detectSlopDensity(ctx),
  ];

  // Deduplicate identical ruleId + file + line + message
  const seen = new Set<string>();
  const deduped: Finding[] = [];

  for (const f of raw) {
    if (disabled.has(f.ruleId) || allowed.has(f.ruleId)) continue;
    const key = `${f.ruleId}|${f.file ?? ""}|${f.line ?? ""}|${f.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(f);
  }

  const severityOrder: Record<Finding["severity"], number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
  };

  deduped.sort((a, b) => {
    const s = severityOrder[a.severity] - severityOrder[b.severity];
    if (s !== 0) return s;
    return a.ruleId.localeCompare(b.ruleId);
  });

  return deduped;
}
