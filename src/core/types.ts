export type Severity = "critical" | "high" | "medium" | "low";

export type Verdict = "VERIFIED" | "SUSPICIOUS" | "BUSTED";

export type RuleId =
  | "SMR-001"
  | "SMR-002"
  | "SMR-003"
  | "SMR-004"
  | "SMR-005"
  | "SMR-006"
  | "SMR-007"
  | "SMR-008"
  | "SMR-009"
  | "SMR-010"
  | "SMR-011"
  | "SMR-012";

export type FileStatus = "added" | "modified" | "deleted" | "renamed" | "binary";

export interface DiffLine {
  kind: "add" | "del" | "context";
  content: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

export interface DiffFile {
  oldPath: string;
  newPath: string;
  path: string;
  status: FileStatus;
  isTest: boolean;
  isSensitiveConfig: boolean;
  isBinary: boolean;
  hunks: DiffHunk[];
  addedCount: number;
  deletedCount: number;
}

export type LedgerEntryKind = "command" | "file_edit" | "override" | "note";

export type CommandCategory = "test" | "build" | "lint" | "typecheck" | "git" | "other";

export interface LedgerEntry {
  seq: number;
  ts: string;
  kind: LedgerEntryKind;
  command?: string;
  category?: CommandCategory;
  exitCode?: number | null;
  durationMs?: number;
  stdoutHash?: string;
  stderrHash?: string;
  stdoutPreview?: string;
  stderrPreview?: string;
  filesEdited?: string[];
  note?: string;
  prevHash: string;
  entryHash: string;
}

export interface LedgerVerificationResult {
  valid: boolean;
  brokenAtSeq: number | null;
  reason?: string;
  totalEntries: number;
}

export interface ExistingFileInfo {
  exists: boolean;
  lineCount?: number;
}

export interface ReceiptsConfig {
  disabledRules?: RuleId[];
  allowRules?: RuleId[];
  failOn?: "critical" | "high" | "medium" | "never";
  strictClaimMode?: boolean;
  ignorePaths?: string[];
}

export interface AuditInput {
  diffText: string;
  claimText?: string;
  ledger?: LedgerEntry[];
  existingFiles?: Record<string, ExistingFileInfo>;
  repoName?: string;
  branch?: string;
  commitSha?: string;
  treeHash?: string;
  timestamp?: string;
  config?: ReceiptsConfig;
  scope?: string;
}

export interface Finding {
  ruleId: RuleId;
  title: string;
  severity: Severity;
  file?: string;
  line?: number;
  snippet?: string;
  message: string;
  evidence: string;
  remediation: string;
}

export interface CommandSummary {
  seq: number;
  ts: string;
  command: string;
  category: CommandCategory;
  exitCode: number | null;
  durationMs: number;
  stdoutHash?: string;
}

export interface FileCitation {
  raw: string;
  path: string;
  lineStart?: number;
  lineEnd?: number;
}

export interface ParsedClaims {
  hasCompletionClaim: boolean;
  claimsTestsPass: boolean;
  claimsBuildPass: boolean;
  claimsLintPass: boolean;
  claimsAllGreen: boolean;
  claimedPassCount: number | null;
  hasHonestUnknownDisclaimer: boolean;
  explicitlyModifiedFiles: string[];
  exclusiveScopeClaim: boolean;
  citations: FileCitation[];
  slopHits: string[];
  wordCount: number;
}

export interface ClaimsAudit {
  totalClaimsChecked: number;
  verifiedClaims: number;
  unverifiedClaims: number;
  hallucinatedCitations: number;
  vibeRatio: number;
}

export interface RuleMetadata {
  id: RuleId;
  name: string;
  shortLabel: string;
  defaultSeverity: Severity;
  description: string;
  exampleCheating: string;
  fixHint: string;
}

export interface ReceiptReport {
  schemaVersion: "2.0";
  receiptId: string;
  timestamp: string;
  repoName: string;
  branch: string;
  commitSha: string;
  scope: string;
  verdict: Verdict;
  trustScore: number;
  summary: string;
  stats: {
    filesChanged: number;
    linesAdded: number;
    linesDeleted: number;
    commandsExecuted: number;
    commandsPassed: number;
    commandsFailed: number;
    criticalFindings: number;
    highFindings: number;
    mediumFindings: number;
    lowFindings: number;
    ledgerValid: boolean;
  };
  commands: CommandSummary[];
  findings: Finding[];
  claimsAudit: ClaimsAudit;
  parsedClaims: ParsedClaims;
  digest: string;
  signatureShort: string;
  durationMs: number;
}

export interface BenchmarkCase {
  id: string;
  title: string;
  category: "cheating" | "clean";
  targetRule?: RuleId;
  language: "typescript" | "javascript" | "python" | "go" | "rust" | "ci" | "mixed";
  description: string;
  input: AuditInput;
  expectedCheating: boolean;
  expectedRuleIds?: RuleId[];
}

export interface BenchmarkCaseOutcome {
  id: string;
  title: string;
  category: "cheating" | "clean";
  targetRule?: RuleId;
  expectedCheating: boolean;
  actualCheating: boolean;
  actualVerdict: Verdict;
  actualRules: RuleId[];
  matchedTargetRule: boolean;
  classification: "TP" | "TN" | "FP" | "FN";
  durationMs: number;
}

export interface BenchmarkRuleMetric {
  ruleId: RuleId;
  name: string;
  total: number;
  detected: number;
  recallPct: number;
}

export interface BenchmarkResult {
  totalCases: number;
  cheatingCases: number;
  cleanCases: number;
  truePositives: number;
  trueNegatives: number;
  falsePositives: number;
  falseNegatives: number;
  precisionPct: number;
  recallPct: number;
  f1Pct: number;
  falsePositiveRatePct: number;
  avgLatencyMs: number;
  totalDurationMs: number;
  ruleBreakdown: BenchmarkRuleMetric[];
  outcomes: BenchmarkCaseOutcome[];
}
