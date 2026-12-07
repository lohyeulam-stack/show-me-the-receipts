import type { ReceiptReport, Severity } from "../types.js";

export interface TerminalRenderOptions {
  color?: boolean;
  width?: number;
}

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",
  bgRed: "\x1b[41m",
  bgGreen: "\x1b[42m",
  bgYellow: "\x1b[43m",
};

function wrapLine(text: string, maxLen: number): string[] {
  const clean = text.replace(/\r?\n/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      if (w.length > maxLen) {
        for (let i = 0; i < w.length; i += maxLen) {
          lines.push(w.slice(i, i + maxLen));
        }
      } else {
        current = w;
      }
    } else if (current.length + 1 + w.length <= maxLen) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      if (w.length > maxLen) {
        for (let i = 0; i < w.length; i += maxLen) {
          lines.push(w.slice(i, i + maxLen));
        }
        current = "";
      } else {
        current = w;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function padRow(inner: string, innerWidth: number): string {
  const plainLen = inner.length;
  const pad = Math.max(0, innerWidth - plainLen);
  return `| ${inner}${" ".repeat(pad)} |`;
}

function severityTag(sev: Severity): string {
  return sev.toUpperCase().padEnd(8);
}

export function renderTerminalReceipt(
  report: ReceiptReport,
  options: TerminalRenderOptions = {},
): string {
  const useColor = options.color ?? false;
  const width = Math.max(60, options.width ?? 68);
  const innerWidth = width - 4;

  const paint = (code: string, text: string) =>
    useColor ? `${code}${text}${ANSI.reset}` : text;

  const sawCount = Math.floor(width / 2);
  const topSaw = "/\\".repeat(sawCount);
  const botSaw = "\\/".repeat(sawCount);
  const divider = `+${"-".repeat(width - 2)}+`;
  const dashed = `| ${"-".repeat(innerWidth)} |`;

  const lines: string[] = [];
  lines.push(paint(ANSI.dim, topSaw));
  lines.push(divider);
  lines.push(padRow("SHOW ME THE RECEIPTS  //  PROOF-OF-WORK AUDIT", innerWidth));
  lines.push(padRow(`ID: ${report.receiptId}    DATE: ${report.timestamp.slice(0, 19)}Z`, innerWidth));
  lines.push(
    padRow(
      `REPO: ${report.repoName} (${report.branch})  SCOPE: ${report.scope}`,
      innerWidth,
    ),
  );
  lines.push(dashed);

  const verdictColor =
    report.verdict === "VERIFIED"
      ? ANSI.green
      : report.verdict === "SUSPICIOUS"
        ? ANSI.yellow
        : ANSI.red;

  const verdictLine = `VERDICT: [ ${report.verdict} ]   TRUST SCORE: ${report.trustScore}/100`;
  lines.push(
    `| ${paint(`${ANSI.bold}${verdictColor}`, verdictLine)}${" ".repeat(Math.max(0, innerWidth - verdictLine.length))} |`,
  );
  lines.push(
    padRow(
      `DIFF: ${report.stats.filesChanged} file(s), +${report.stats.linesAdded} / -${report.stats.linesDeleted} lines`,
      innerWidth,
    ),
  );
  lines.push(
    padRow(
      `CMDS: ${report.stats.commandsPassed} passed, ${report.stats.commandsFailed} failed, ${report.stats.commandsExecuted} total  LEDGER: ${report.stats.ledgerValid ? "VALID" : "TAMPERED"}`,
      innerWidth,
    ),
  );

  lines.push(dashed);
  lines.push(padRow("COMMAND RECEIPTS", innerWidth));
  if (report.commands.length === 0) {
    lines.push(padRow("  (none recorded in .receipts/ledger.jsonl)", innerWidth));
  } else {
    for (const cmd of report.commands.slice(-8)) {
      const status = cmd.exitCode === 0 ? "PASS" : `FAIL(${cmd.exitCode ?? "?"})`;
      const text = `  #${cmd.seq} [${status}] ${cmd.command} (${cmd.durationMs}ms)`;
      for (const wrapped of wrapLine(text, innerWidth)) {
        const colored =
          cmd.exitCode === 0
            ? paint(ANSI.green, wrapped)
            : paint(ANSI.red, wrapped);
        lines.push(`| ${colored}${" ".repeat(Math.max(0, innerWidth - wrapped.length))} |`);
      }
    }
  }

  lines.push(dashed);
  lines.push(padRow(`FORENSIC FINDINGS (${report.findings.length})`, innerWidth));
  if (report.findings.length === 0) {
    const okMsg = "  [OK] Zero cheating, bypass, or hallucination signals detected.";
    lines.push(`| ${paint(ANSI.green, okMsg)}${" ".repeat(Math.max(0, innerWidth - okMsg.length))} |`);
  } else {
    for (const f of report.findings) {
      const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : "session";
      const header = `  [${severityTag(f.severity)}] ${f.ruleId} ${f.title} (${loc})`;
      const sevColor =
        f.severity === "critical"
          ? ANSI.red
          : f.severity === "high"
            ? ANSI.yellow
            : ANSI.cyan;
      for (const w of wrapLine(header, innerWidth)) {
        lines.push(`| ${paint(`${ANSI.bold}${sevColor}`, w)}${" ".repeat(Math.max(0, innerWidth - w.length))} |`);
      }
      for (const w of wrapLine(`    -> ${f.message}`, innerWidth)) {
        lines.push(padRow(w, innerWidth));
      }
      for (const w of wrapLine(`    fix: ${f.remediation}`, innerWidth)) {
        lines.push(`| ${paint(ANSI.dim, w)}${" ".repeat(Math.max(0, innerWidth - w.length))} |`);
      }
    }
  }

  lines.push(dashed);
  lines.push(padRow(`SHA-256: ${report.digest.slice(0, 48)}...`, innerWidth));
  lines.push(padRow(`SIG: ${report.signatureShort}   "Receipts, not vibes."`, innerWidth));
  lines.push(divider);
  lines.push(paint(ANSI.dim, botSaw));

  return lines.join("\n");
}
