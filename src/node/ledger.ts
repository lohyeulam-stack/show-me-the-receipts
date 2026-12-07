import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { classifyCommand } from "../core/claim-parser.js";
import { normalizePath } from "../core/diff-parser.js";
import { computeEntryHash, GENESIS_HASH, sha256Hex, verifyLedgerChain } from "../core/sha256.js";
import type { CommandCategory, LedgerEntry, LedgerEntryKind, LedgerVerificationResult } from "../core/types.js";

export function resolveLedgerPath(cwd: string): string {
  if (process.env.RECEIPTS_LEDGER_PATH) {
    return path.resolve(cwd, process.env.RECEIPTS_LEDGER_PATH);
  }
  return path.join(cwd, ".receipts", "ledger.jsonl");
}

export function readLedger(cwd: string): LedgerEntry[] {
  const ledgerPath = resolveLedgerPath(cwd);
  if (!fs.existsSync(ledgerPath)) return [];
  const raw = fs.readFileSync(ledgerPath, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const entries: LedgerEntry[] = [];
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line) as LedgerEntry;
      entries.push(parsed);
    } catch {
      // Push malformed placeholder so verifyLedgerChain detects corruption rather than silently dropping
      entries.push({
        seq: entries.length + 1,
        ts: new Date().toISOString(),
        kind: "note",
        note: "CORRUPTED_JSON_LINE",
        prevHash: "INVALID",
        entryHash: "INVALID",
      });
    }
  }
  return entries;
}

export function verifyLedgerFile(cwd: string): LedgerVerificationResult {
  const entries = readLedger(cwd);
  return verifyLedgerChain(entries);
}

export function clearLedger(cwd: string): boolean {
  const ledgerPath = resolveLedgerPath(cwd);
  if (fs.existsSync(ledgerPath)) {
    fs.unlinkSync(ledgerPath);
    return true;
  }
  return false;
}

export function appendLedgerEntry(
  cwd: string,
  payload: {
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
    ts?: string;
  },
): LedgerEntry {
  const ledgerPath = resolveLedgerPath(cwd);
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });

  const existing = readLedger(cwd);
  const last = existing[existing.length - 1];
  const seq = existing.length + 1;
  const prevHash = last ? last.entryHash : GENESIS_HASH;

  const normalizedFiles = payload.filesEdited?.map((f) => normalizePath(f));

  const base: Omit<LedgerEntry, "entryHash"> = {
    seq,
    ts: payload.ts ?? new Date().toISOString(),
    kind: payload.kind,
    command: payload.command,
    category: payload.category,
    exitCode: payload.exitCode,
    durationMs: payload.durationMs,
    stdoutHash: payload.stdoutHash,
    stderrHash: payload.stderrHash,
    stdoutPreview: payload.stdoutPreview,
    stderrPreview: payload.stderrPreview,
    filesEdited: normalizedFiles,
    note: payload.note,
    prevHash,
  };

  const entryHash = computeEntryHash(base);
  const fullEntry: LedgerEntry = { ...base, entryHash };
  fs.appendFileSync(ledgerPath, `${JSON.stringify(fullEntry)}\n`, "utf8");
  return fullEntry;
}

function quoteShellArg(arg: string): string {
  if (!/[\s()'"&|;<>*?$\\[\]{}!]/.test(arg)) return arg;
  if (process.platform === "win32") {
    return `"${arg.replace(/"/g, '\\"')}"`;
  }
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

export function recordCommand(
  cwd: string,
  commandParts: string[],
  options: { quiet?: boolean; timeoutMs?: number } = {},
): { exitCode: number; entry: LedgerEntry; stdout: string; stderr: string } {
  const commandStr =
    commandParts.length === 1
      ? commandParts[0]!
      : commandParts.map((p) => quoteShellArg(p)).join(" ");

  const startedAt = Date.now();
  const result = spawnSync(commandStr, {
    cwd,
    shell: true,
    encoding: "utf8",
    timeout: options.timeoutMs ?? 120_000,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["inherit", "pipe", "pipe"],
  });

  const durationMs = Math.max(1, Date.now() - startedAt);
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";

  if (!options.quiet) {
    if (stdout) process.stdout.write(stdout);
    if (stderr) process.stderr.write(stderr);
  }

  const exitCode =
    typeof result.status === "number"
      ? result.status
      : result.error
        ? 1
        : 1;

  const entry = appendLedgerEntry(cwd, {
    kind: "command",
    command: commandStr,
    category: classifyCommand(commandStr),
    exitCode,
    durationMs,
    stdoutHash: sha256Hex(stdout),
    stderrHash: sha256Hex(stderr),
    stdoutPreview: stdout.slice(-800),
    stderrPreview: stderr.slice(-800),
  });

  return { exitCode, entry, stdout, stderr };
}
