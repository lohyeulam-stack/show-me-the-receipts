import type { ReceiptReport } from "../types.js";

export const PR_COMMENT_MARKER = "<!-- show-me-the-receipts:pr-comment -->";

function escapeMdCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

export function renderMarkdownReceipt(report: ReceiptReport): string {
  const icon =
    report.verdict === "VERIFIED"
      ? "✅"
      : report.verdict === "SUSPICIOUS"
        ? "⚠️"
        : "🚨";

  const lines: string[] = [];
  lines.push(PR_COMMENT_MARKER);
  lines.push(`### ${icon} Show Me The Receipts — \`${report.verdict}\` (${report.trustScore}/100)`);
  lines.push("");
  lines.push(
    `**Receipt ID:** \`${report.receiptId}\` · **Scope:** \`${report.scope}\` · **Diff:** \`${report.stats.filesChanged} file(s)\` (\`+${report.stats.linesAdded}\` / \`-${report.stats.linesDeleted}\`) · **Ledger:** \`${report.stats.ledgerValid ? "VALID" : "TAMPERED"}\``,
  );
  lines.push("");

  lines.push("#### Execution Ledger");
  if (report.commands.length === 0) {
    lines.push("> No verified command receipts recorded in `.receipts/ledger.jsonl`.");
  } else {
    lines.push("| # | Status | Category | Command | Duration | Output Hash |");
    lines.push("|---:|:---|:---|:---|---:|:---|");
    for (const cmd of report.commands) {
      const status = cmd.exitCode === 0 ? "✅ exit 0" : `❌ exit ${cmd.exitCode ?? "?"}`;
      const hash = cmd.stdoutHash ? `\`${cmd.stdoutHash.slice(0, 10)}\`` : "`-`";
      lines.push(
        `| ${cmd.seq} | ${status} | \`${cmd.category}\` | \`${escapeMdCell(cmd.command)}\` | ${cmd.durationMs}ms | ${hash} |`,
      );
    }
  }
  lines.push("");

  lines.push(`#### Forensic Findings (${report.findings.length})`);
  if (report.findings.length === 0) {
    lines.push("✅ Zero cheating, gate bypass, assertion hollowing, or hallucinated citation signals detected.");
  } else {
    lines.push("| Rule | Severity | Location | Finding |");
    lines.push("|:---|:---|:---|:---|");
    for (const f of report.findings) {
      const loc = f.file ? `\`${f.file}${f.line ? `:${f.line}` : ""}\`` : "`session`";
      lines.push(
        `| \`${f.ruleId}\` | **${f.severity.toUpperCase()}** | ${loc} | ${escapeMdCell(f.message)} |`,
      );
    }
    lines.push("");
    lines.push("<details>");
    lines.push("<summary>Evidence & Remediation Details</summary>");
    lines.push("");
    for (const f of report.findings) {
      const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : "session";
      lines.push(`- **${f.ruleId} · ${f.title}** (\`${loc}\`)`);
      lines.push(`  - Evidence: \`${f.evidence}\``);
      lines.push(`  - Fix: ${f.remediation}`);
    }
    lines.push("");
    lines.push("</details>");
  }

  lines.push("");
  lines.push(
    `<sub>Verified deterministically by <a href="https://github.com/lohyeulam-stack/show-me-the-receipts">Show Me The Receipts</a> · <a href="https://lohyeulam-stack.github.io/show-me-the-receipts/">Browser Playground</a> · SHA-256 <code>${report.digest.slice(0, 16)}</code> · "Receipts, not vibes."</sub>`,
  );

  return lines.join("\n");
}
