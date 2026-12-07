import { classifyCommand, parseClaims } from "./claim-parser.js";
import { runAllDetectors } from "./detectors.js";
import { parseUnifiedDiff } from "./diff-parser.js";
import { sha256Hex, verifyLedgerChain } from "./sha256.js";
import type {
  AuditInput,
  CommandSummary,
  Finding,
  ReceiptReport,
  Verdict,
} from "./types.js";

function matchesIgnoreGlob(filePath: string, patterns: string[]): boolean {
  for (const pat of patterns) {
    const clean = pat.trim().replace(/\\/g, "/");
    if (!clean) continue;
    if (clean.endsWith("/**")) {
      const prefix = clean.slice(0, -3);
      if (filePath.startsWith(prefix)) return true;
    } else if (clean.startsWith("*.")) {
      if (filePath.endsWith(clean.slice(1))) return true;
    } else if (filePath === clean || filePath.startsWith(`${clean}/`)) {
      return true;
    }
  }
  return false;
}

function computeTrustScore(findings: Finding[], ledgerValid: boolean): number {
  let score = 100;
  if (!ledgerValid) score -= 40;

  // Cap single-rule spam at max 2x impact per rule so repeated lines don't skew fairness disproportionately
  const ruleCounts = new Map<string, number>();
  for (const f of findings) {
    const count = (ruleCounts.get(f.ruleId) ?? 0) + 1;
    ruleCounts.set(f.ruleId, count);
    if (count > 3) continue;

    switch (f.severity) {
      case "critical":
        score -= 35;
        break;
      case "high":
        score -= 20;
        break;
      case "medium":
        score -= 10;
        break;
      case "low":
        score -= 5;
        break;
    }
  }

  return Math.max(0, Math.min(100, score));
}

function determineVerdict(
  findings: Finding[],
  trustScore: number,
  ledgerValid: boolean,
): Verdict {
  if (!ledgerValid) return "BUSTED";
  if (findings.some((f) => f.severity === "critical")) return "BUSTED";
  if (trustScore < 60) return "BUSTED";
  if (findings.some((f) => f.severity === "high" || f.severity === "medium") || trustScore < 85) {
    return "SUSPICIOUS";
  }
  return "VERIFIED";
}

function buildSummary(
  verdict: Verdict,
  trustScore: number,
  findings: Finding[],
  commands: CommandSummary[],
  filesChanged: number,
): string {
  const passed = commands.filter((c) => c.exitCode === 0).length;
  if (verdict === "VERIFIED") {
    return `VERIFIED (${trustScore}/100): ${filesChanged} file(s) audited, ${passed}/${commands.length} command(s) exited 0, 0 cheating findings.`;
  }
  const topRules = Array.from(new Set(findings.map((f) => f.ruleId))).slice(0, 3).join(", ");
  return `${verdict} (${trustScore}/100): ${findings.length} finding(s) [${topRules}] across ${filesChanged} file(s).`;
}

export function audit(input: AuditInput): ReceiptReport {
  const startedAt = Date.now();
  const config = input.config ?? {};
  const ledger = input.ledger ?? [];
  const ledgerVerification = verifyLedgerChain(ledger);

  const rawDiffFiles = parseUnifiedDiff(input.diffText ?? "");
  const ignorePatterns = config.ignorePaths ?? [];
  const diffFiles =
    ignorePatterns.length > 0
      ? rawDiffFiles.filter((f) => !matchesIgnoreGlob(f.path, ignorePatterns))
      : rawDiffFiles;

  const parsedClaims = parseClaims(input.claimText);

  const commands: CommandSummary[] = ledger
    .filter((e) => e.kind === "command" && typeof e.command === "string")
    .map((e) => ({
      seq: e.seq,
      ts: e.ts,
      command: e.command ?? "",
      category: e.category ?? classifyCommand(e.command ?? ""),
      exitCode: e.exitCode ?? null,
      durationMs: e.durationMs ?? 0,
      stdoutHash: e.stdoutHash,
    }));

  const findings = runAllDetectors({
    input,
    diffFiles,
    parsedClaims,
    ledger,
    ledgerVerification,
    commands,
    config,
  });

  if (!ledgerVerification.valid) {
    findings.unshift({
      ruleId: "SMR-001",
      title: "Execution Ledger Tampering Detected",
      severity: "critical",
      message: ledgerVerification.reason ?? "Ledger hash chain failed integrity verification.",
      evidence: `Broken at sequence #${ledgerVerification.brokenAtSeq}`,
      remediation: "Reset tampered `.receipts/ledger.jsonl` and re-run commands honestly via `receipts run`.",
    });
  }

  const linesAdded = diffFiles.reduce((acc, f) => acc + f.addedCount, 0);
  const linesDeleted = diffFiles.reduce((acc, f) => acc + f.deletedCount, 0);
  const commandsPassed = commands.filter((c) => c.exitCode === 0).length;
  const commandsFailed = commands.filter((c) => c.exitCode !== null && c.exitCode !== 0).length;

  const criticalFindings = findings.filter((f) => f.severity === "critical").length;
  const highFindings = findings.filter((f) => f.severity === "high").length;
  const mediumFindings = findings.filter((f) => f.severity === "medium").length;
  const lowFindings = findings.filter((f) => f.severity === "low").length;

  const trustScore = computeTrustScore(findings, ledgerVerification.valid);
  const verdict = determineVerdict(findings, trustScore, ledgerVerification.valid);

  // Compute claims audit metrics
  let totalClaimsChecked = 0;
  let unverifiedClaims = 0;
  if (parsedClaims.claimsTestsPass) totalClaimsChecked++;
  if (parsedClaims.claimsBuildPass) totalClaimsChecked++;
  if (parsedClaims.claimsLintPass) totalClaimsChecked++;
  if (parsedClaims.explicitlyModifiedFiles.length > 0) {
    totalClaimsChecked += parsedClaims.explicitlyModifiedFiles.length;
  }
  const hallucinatedCitations = findings.filter((f) => f.ruleId === "SMR-009").length;
  const claimRuleViolations = findings.filter(
    (f) => f.ruleId === "SMR-001" || f.ruleId === "SMR-010",
  ).length;
  unverifiedClaims = Math.min(totalClaimsChecked, claimRuleViolations + hallucinatedCitations);
  const verifiedClaims = Math.max(0, totalClaimsChecked - unverifiedClaims);
  const vibeRatio = Number(
    (
      parsedClaims.slopHits.length /
      Math.max(1, parsedClaims.citations.length + commandsPassed)
    ).toFixed(2),
  );

  const timestamp = input.timestamp ?? new Date().toISOString();
  const repoName = input.repoName ?? "workspace";
  const branch = input.branch ?? "main";
  const commitSha = input.commitSha ?? "HEAD";
  const scope = input.scope ?? "working-tree";

  const digestPayload = JSON.stringify({
    repoName,
    branch,
    commitSha,
    scope,
    verdict,
    trustScore,
    linesAdded,
    linesDeleted,
    commands: commands.map((c) => ({ cmd: c.command, exit: c.exitCode, out: c.stdoutHash })),
    findings: findings.map((f) => ({ id: f.ruleId, file: f.file, line: f.line })),
  });
  const digest = sha256Hex(digestPayload);
  const signatureShort = digest.slice(0, 12).toUpperCase();
  const receiptId = `RCPT-${signatureShort}`;

  const durationMs = Math.max(1, Date.now() - startedAt);

  return {
    schemaVersion: "2.0",
    receiptId,
    timestamp,
    repoName,
    branch,
    commitSha,
    scope,
    verdict,
    trustScore,
    summary: buildSummary(verdict, trustScore, findings, commands, diffFiles.length),
    stats: {
      filesChanged: diffFiles.length,
      linesAdded,
      linesDeleted,
      commandsExecuted: commands.length,
      commandsPassed,
      commandsFailed,
      criticalFindings,
      highFindings,
      mediumFindings,
      lowFindings,
      ledgerValid: ledgerVerification.valid,
    },
    commands,
    findings,
    claimsAudit: {
      totalClaimsChecked,
      verifiedClaims,
      unverifiedClaims,
      hallucinatedCitations,
      vibeRatio,
    },
    parsedClaims,
    digest,
    signatureShort,
    durationMs,
  };
}
