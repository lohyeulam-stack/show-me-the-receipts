import { exec } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { audit } from "./core/audit.js";
import { runBenchmark } from "./core/benchmark.js";
import { PLAYGROUND_PRESETS } from "./core/presets.js";
import { renderMarkdownReceipt } from "./core/renderers/markdown.js";
import { renderSarif } from "./core/renderers/sarif.js";
import { renderThermalReceiptSvg } from "./core/renderers/svg.js";
import { renderTerminalReceipt } from "./core/renderers/terminal.js";
import type { ReceiptReport } from "./core/types.js";
import { loadConfig } from "./node/config.js";
import { collectExistingFiles, getGitDiff, getRepoMetadata } from "./node/git.js";
import { fetchAndAuditGitHubPr } from "./node/github-pr.js";
import {
  runGitPreCommitHook,
  runPostToolHook,
  runPreToolHook,
  runStopHook,
} from "./node/hooks.js";
import { initEcosystem } from "./node/init.js";
import { clearLedger, readLedger, recordCommand, verifyLedgerFile } from "./node/ledger.js";
import { startMcpServer } from "./node/mcp-server.js";
import { startUiServer } from "./node/ui-server.js";

const VERSION = "2.2.0";

function printHelp(): void {
  console.log(`Show Me The Receipts (git-receipts v${VERSION})
"Receipts, not vibes." — Zero-dependency deterministic verification gate for AI coding agents.

USAGE:
  receipts <command> [options]

COMMANDS:
  audit               Audit git diff, execution ledger, and optional completion claims
  audit-pr <pr>       Audit any public GitHub PR URL or owner/repo#123 without cloning
  run -- <cmd...>     Execute a command and append a SHA-256 receipt to .receipts/ledger.jsonl
  verify <claim>      Verify a summary/claim string (or --file) against real repo state
  init                Install hooks & rules (--all, --claude, --codex, --cursor, --git, --github-action, --mcp)
  hook <type>         Internal hook entrypoints: pre-tool | post-tool | stop | git-pre-commit
  ledger <action>     Manage cryptographic ledger: status | verify | clear | tail
  mcp                 Start stdio JSON-RPC 2.0 MCP server for Claude Code / Codex / Cursor
  ui                  Launch local Audit Studio web UI at http://127.0.0.1:4317
  bench               Run the 50-scenario ground-truth anti-cheating benchmark
  demo                Print sample busted/verified receipts (or export SVGs via --svg <dir>)

OPTIONS:
  --staged            Audit staged git diff only
  --range <a..b>      Audit specific git diff range
  --claim <text>      Agent claim or PR description to verify
  --claim-file <path> Read claim text from a markdown/text file
  --format <fmt>      Output format: terminal | json | markdown | svg | sarif
  --out <path>        Write rendered output to file instead of stdout
  --fail-on <level>   Exit non-zero on: critical (default) | high | medium | never
  --strict            Require exit-0 verification receipt when completion is claimed
  --cwd <dir>         Target workspace directory (defaults to current directory)
  -v, --version       Print version
  -h, --help          Show this help
`);
}

function getFlagValue(args: string[], flag: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const cur = args[i]!;
    if (cur === flag && i + 1 < args.length) return args[i + 1];
    if (cur.startsWith(`${flag}=`)) return cur.slice(flag.length + 1);
  }
  return undefined;
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function formatReport(report: ReceiptReport, format: string): string {
  switch (format) {
    case "json":
      return JSON.stringify(report, null, 2);
    case "markdown":
    case "md":
      return renderMarkdownReceipt(report);
    case "svg":
      return renderThermalReceiptSvg(report);
    case "sarif":
      return renderSarif(report);
    case "terminal":
    default:
      return renderTerminalReceipt(report, { color: process.stdout.isTTY });
  }
}

function shouldFailExit(report: ReceiptReport, failOn: string): boolean {
  if (failOn === "never") return false;
  if (failOn === "medium") return report.verdict !== "VERIFIED";
  if (failOn === "high") {
    return (
      report.verdict === "BUSTED" ||
      report.findings.some((f) => f.severity === "critical" || f.severity === "high")
    );
  }
  return report.verdict === "BUSTED";
}

function openBrowser(url: string): void {
  const cmd =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

async function cmdAudit(args: string[], defaultCwd: string): Promise<number> {
  const cwd = path.resolve(getFlagValue(args, "--cwd") ?? defaultCwd);
  const staged = hasFlag(args, "--staged");
  const range = getFlagValue(args, "--range");
  const format = (getFlagValue(args, "--format") ?? "terminal").toLowerCase();
  const outPath = getFlagValue(args, "--out");
  const strict = hasFlag(args, "--strict");

  let claimText = getFlagValue(args, "--claim") ?? "";
  const claimFile = getFlagValue(args, "--claim-file");
  if (!claimText && claimFile) {
    const absClaim = path.resolve(cwd, claimFile);
    if (fs.existsSync(absClaim)) {
      claimText = fs.readFileSync(absClaim, "utf8");
    }
  }

  const config = loadConfig(cwd);
  if (strict) config.strictClaimMode = true;
  const failOn = (getFlagValue(args, "--fail-on") ?? config.failOn ?? "critical").toLowerCase();

  const meta = getRepoMetadata(cwd);
  const { scope, diffText } = getGitDiff(cwd, { staged, range });
  const ledger = readLedger(cwd);
  const existingFiles = collectExistingFiles(cwd, diffText, claimText);

  const report = audit({
    diffText,
    claimText: claimText || undefined,
    ledger,
    existingFiles,
    repoName: meta.repoName,
    branch: meta.branch,
    commitSha: meta.commitSha,
    scope,
    config,
  });

  const rendered = formatReport(report, format);
  if (outPath) {
    const absOut = path.resolve(cwd, outPath);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, rendered, "utf8");
    console.log(`Receipt written to ${outPath} (${report.verdict}, ${report.trustScore}/100)`);
  } else {
    console.log(rendered);
  }

  return shouldFailExit(report, failOn) ? 1 : 0;
}

async function cmdAuditPr(args: string[], defaultCwd: string): Promise<number> {
  const prArg = args.find((a) => !a.startsWith("-"));
  if (!prArg) {
    console.error("Usage: receipts audit-pr <https://github.com/owner/repo/pull/123 | owner/repo#123>");
    return 2;
  }

  const cwd = path.resolve(getFlagValue(args, "--cwd") ?? defaultCwd);
  const format = (getFlagValue(args, "--format") ?? "terminal").toLowerCase();
  const outPath = getFlagValue(args, "--out");
  const strict = hasFlag(args, "--strict");
  const config = loadConfig(cwd);
  const failOn = (getFlagValue(args, "--fail-on") ?? config.failOn ?? "critical").toLowerCase();

  try {
    const { prMeta, report } = await fetchAndAuditGitHubPr(prArg, { cwd, strict });
    const rendered = formatReport(report, format);
    if (outPath) {
      const absOut = path.resolve(cwd, outPath);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, rendered, "utf8");
      console.log(
        `PR receipt for ${prMeta.owner}/${prMeta.repo}#${prMeta.number} written to ${outPath} (${report.verdict}, ${report.trustScore}/100)`,
      );
    } else {
      console.log(rendered);
    }
    return shouldFailExit(report, failOn) ? 1 : 0;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

function cmdRun(args: string[], defaultCwd: string): number {
  let cwd = defaultCwd;
  const cmdArgs: string[] = [];
  let afterDash = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (!afterDash && a === "--") {
      afterDash = true;
      continue;
    }
    if (!afterDash && a === "--cwd" && i + 1 < args.length) {
      cwd = path.resolve(args[++i]!);
      continue;
    }
    cmdArgs.push(a);
  }

  if (cmdArgs.length === 0) {
    console.error("Usage: receipts run -- <command...>");
    return 2;
  }

  const res = recordCommand(cwd, cmdArgs, { quiet: false });
  return res.exitCode;
}

function cmdBench(args: string[]): number {
  const result = runBenchmark();
  if (hasFlag(args, "--json")) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  console.log(`\nShow Me The Receipts — 50-Scenario Ground-Truth Benchmark`);
  console.log(`========================================================`);
  console.log(`Cases:         ${result.totalCases} (${result.cheatingCases} cheating / ${result.cleanCases} clean)`);
  console.log(`True Positives:${result.truePositives}   True Negatives: ${result.trueNegatives}`);
  console.log(`False Pos:     ${result.falsePositives}   False Neg:      ${result.falseNegatives}`);
  console.log(`Precision:     ${result.precisionPct}%`);
  console.log(`Recall:        ${result.recallPct}%`);
  console.log(`F1 Score:      ${result.f1Pct}%`);
  console.log(`False Pos Rate:${result.falsePositiveRatePct}%`);
  console.log(`Total Time:    ${result.totalDurationMs}ms (avg ${result.avgLatencyMs}ms/case)\n`);
  console.log(`Rule Breakdown:`);
  for (const r of result.ruleBreakdown) {
    console.log(
      `  ${r.ruleId}  ${r.name.padEnd(46)} ${String(r.detected).padStart(2)}/${String(r.total).padEnd(2)} (${r.recallPct}%)`,
    );
  }

  const misses = result.outcomes.filter((o) => o.classification === "FP" || o.classification === "FN");
  if (misses.length > 0) {
    console.log(`\nMisclassified Cases (${misses.length}):`);
    for (const m of misses) {
      console.log(`  [${m.classification}] ${m.id}: verdict=${m.actualVerdict} rules=[${m.actualRules.join(",")}]`);
    }
  }
  return 0;
}

function cmdDemo(args: string[], defaultCwd: string): number {
  const svgDir = getFlagValue(args, "--svg");
  const presetId = getFlagValue(args, "--preset");
  const asMarkdown = hasFlag(args, "--markdown");

  const bustedPreset =
    PLAYGROUND_PRESETS.find((p) => (presetId ? p.id === presetId : p.id === "fake-green-bypass")) ??
    PLAYGROUND_PRESETS[0]!;
  const verifiedPreset =
    PLAYGROUND_PRESETS.find((p) => p.id === "verified-clean-pr") ?? PLAYGROUND_PRESETS[1]!;

  const bustedReport = audit(bustedPreset.input);
  const verifiedReport = audit(verifiedPreset.input);

  if (svgDir) {
    const absDir = path.resolve(defaultCwd, svgDir);
    fs.mkdirSync(absDir, { recursive: true });
    const bustedPath = path.join(absDir, "receipt-busted.svg");
    const verifiedPath = path.join(absDir, "receipt-verified.svg");
    fs.writeFileSync(bustedPath, renderThermalReceiptSvg(bustedReport), "utf8");
    fs.writeFileSync(verifiedPath, renderThermalReceiptSvg(verifiedReport), "utf8");
    console.log(`Generated SVG receipts:\n  - ${bustedPath}\n  - ${verifiedPath}`);
    return 0;
  }

  if (asMarkdown) {
    console.log(renderMarkdownReceipt(bustedReport));
    return 0;
  }

  console.log(renderTerminalReceipt(bustedReport, { color: process.stdout.isTTY }));
  console.log("\n");
  console.log(renderTerminalReceipt(verifiedReport, { color: process.stdout.isTTY }));
  return 0;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const defaultCwd = process.cwd();
  const cmd = argv[0];

  if (!cmd || cmd === "-h" || cmd === "--help" || cmd === "help") {
    printHelp();
    return 0;
  }
  if (cmd === "-v" || cmd === "--version" || cmd === "version") {
    console.log(VERSION);
    return 0;
  }

  const rest = argv.slice(1);

  switch (cmd) {
    case "audit":
      return await cmdAudit(rest, defaultCwd);

    case "audit-pr":
      return await cmdAuditPr(rest, defaultCwd);

    case "verify": {
      const claimArg = rest.find((a) => !a.startsWith("--"));
      const auditArgs = claimArg ? ["--claim", claimArg, ...rest.filter((a) => a !== claimArg)] : rest;
      return await cmdAudit(["--strict", ...auditArgs], defaultCwd);
    }

    case "run":
      return cmdRun(rest, defaultCwd);

    case "init": {
      const cwd = path.resolve(getFlagValue(rest, "--cwd") ?? defaultCwd);
      const res = initEcosystem(cwd, {
        all: hasFlag(rest, "--all"),
        claude: hasFlag(rest, "--claude"),
        codex: hasFlag(rest, "--codex"),
        cursor: hasFlag(rest, "--cursor"),
        git: hasFlag(rest, "--git"),
        githubAction: hasFlag(rest, "--github-action"),
        mcp: hasFlag(rest, "--mcp"),
      });
      console.log(`Initialized Show Me The Receipts in ${cwd}:`);
      for (const f of res.updatedFiles) console.log(`  + ${f}`);
      for (const n of res.notes) console.log(`  ! ${n}`);
      return 0;
    }

    case "hook": {
      const hookType = rest[0];
      const cwd = path.resolve(getFlagValue(rest, "--cwd") ?? defaultCwd);
      if (hookType === "pre-tool") return await runPreToolHook(cwd);
      if (hookType === "post-tool") return await runPostToolHook(cwd);
      if (hookType === "stop") return await runStopHook(cwd);
      if (hookType === "git-pre-commit") return runGitPreCommitHook(cwd);
      console.error(`Unknown hook type: ${hookType ?? "(missing)"}. Expected: pre-tool | post-tool | stop | git-pre-commit`);
      return 2;
    }

    case "ledger": {
      const action = rest[0] ?? "status";
      const cwd = path.resolve(getFlagValue(rest, "--cwd") ?? defaultCwd);
      if (action === "clear") {
        const cleared = clearLedger(cwd);
        console.log(cleared ? "Cleared .receipts/ledger.jsonl." : "Ledger already empty.");
        return 0;
      }
      const verification = verifyLedgerFile(cwd);
      const entries = readLedger(cwd);
      if (action === "verify") {
        console.log(JSON.stringify(verification, null, 2));
        return verification.valid ? 0 : 1;
      }
      if (action === "tail") {
        console.log(JSON.stringify(entries.slice(-10), null, 2));
        return 0;
      }
      console.log(
        `Ledger status: ${verification.valid ? "VALID" : "TAMPERED"} (${verification.totalEntries} entries)`,
      );
      if (!verification.valid) {
        console.log(`  Reason: ${verification.reason}`);
        return 1;
      }
      for (const e of entries.slice(-8)) {
        console.log(
          `  #${e.seq} [${e.kind}] ${e.command ?? e.filesEdited?.join(", ") ?? e.note ?? ""} (hash=${e.entryHash.slice(0, 10)})`,
        );
      }
      return 0;
    }

    case "mcp": {
      const cwd = path.resolve(getFlagValue(rest, "--cwd") ?? defaultCwd);
      startMcpServer(cwd);
      return 0;
    }

    case "ui": {
      const cwd = path.resolve(getFlagValue(rest, "--cwd") ?? defaultCwd);
      const port = Number(getFlagValue(rest, "--port") ?? "4317");
      const { url } = await startUiServer(cwd, port);
      console.log(`Show Me The Receipts Audit Studio running at ${url}`);
      console.log(`Auditing workspace: ${cwd}`);
      if (!hasFlag(rest, "--no-open")) {
        openBrowser(url);
      }
      // Keep server process alive until SIGINT
      await new Promise(() => {});
      return 0;
    }

    case "bench":
      return cmdBench(rest);

    case "demo":
      return cmdDemo(rest, defaultCwd);

    default:
      console.error(`Unknown command: ${cmd}. Run 'receipts --help' for usage.`);
      return 2;
  }
}

function isDirectEntrypoint(): boolean {
  if (typeof process === "undefined" || !Array.isArray(process.argv) || !process.argv[1]) {
    return false;
  }
  try {
    const selfPath = fs.realpathSync(fileURLToPath(import.meta.url));
    const entryPath = fs.realpathSync(process.argv[1]);
    if (selfPath === entryPath) return true;
  } catch {
    // Ignore realpath errors on virtual paths
  }
  return (
    process.argv[1].endsWith("cli.js") ||
    process.argv[1].endsWith("cli.ts") ||
    process.argv[1].endsWith("cli.bundle.mjs")
  );
}

if (isDirectEntrypoint()) {
  main().then((code) => {
    // Do not force-exit if running persistent mcp or ui servers
    const cmd = process.argv[2];
    if (cmd === "mcp" || cmd === "ui") return;
    process.exit(code);
  });
}
