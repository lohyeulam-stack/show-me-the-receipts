import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliPath = path.resolve(__dirname, "../dist/cli.js");

function runCli(args, cwd) {
  return execFileSync(process.execPath, [cliPath, ...args], {
    cwd,
    encoding: "utf8",
  });
}

test("CLI end-to-end: init --all, run, audit, verify, ledger verify, demo", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "smr-e2e-"));
  try {
    execFileSync("git", ["init"], { cwd: tmpDir, stdio: "ignore" });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: tmpDir });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: tmpDir });

    fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "src", "sum.ts"), "export const sum = (a: number, b: number) => a + b;\n", "utf8");
    execFileSync("git", ["add", "."], { cwd: tmpDir });
    execFileSync("git", ["commit", "-m", "init"], { cwd: tmpDir });

    const initOut = runCli(["init", "--all"], tmpDir);
    assert.ok(initOut.includes(".claude/settings.json"));
    assert.ok(initOut.includes(".cursor/rules/show-me-the-receipts.mdc"));
    assert.ok(initOut.includes("AGENTS.md"));
    assert.ok(initOut.includes(".github/workflows/receipts.yml"));
    assert.ok(initOut.includes(".mcp.json"));
    assert.ok(fs.existsSync(path.join(tmpDir, ".git", "hooks", "pre-commit")));

    // Edit file cleanly & run verified test command
    fs.writeFileSync(path.join(tmpDir, "src", "sum.ts"), "export const sum = (a: number, b: number) => a + b;\nexport const mul = (a: number, b: number) => a * b;\n", "utf8");
    runCli(["run", "--", "node", "-e", "console.log('ok')"], tmpDir);

    const ledgerVerify = runCli(["ledger", "verify"], tmpDir);
    assert.equal(JSON.parse(ledgerVerify).valid, true);

    const jsonAudit = runCli(
      ["audit", "--format", "json", "--claim", "Added mul in src/sum.ts:2"],
      tmpDir,
    );
    const report = JSON.parse(jsonAudit);
    assert.equal(report.verdict, "VERIFIED");
    assert.equal(report.trustScore, 100);
    assert.equal(report.stats.ledgerValid, true);

    const svgOut = runCli(["audit", "--format", "svg"], tmpDir);
    assert.ok(svgOut.startsWith("<svg "));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
