import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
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

test("bin/cli.mjs and hooks/cli.bundle.mjs launchers both execute main once", () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../package.json"), "utf8"),
  );
  const binLauncher = path.resolve(__dirname, "../bin/cli.mjs");
  const bundleLauncher = path.resolve(__dirname, "../hooks/cli.bundle.mjs");

  const binVersion = execFileSync(process.execPath, [binLauncher, "--version"], {
    encoding: "utf8",
  }).trim();
  assert.equal(binVersion, pkg.version);

  const bundleVersion = execFileSync(process.execPath, [bundleLauncher, "--version"], {
    encoding: "utf8",
  }).trim();
  assert.equal(bundleVersion, pkg.version);

  const demoOut = execFileSync(process.execPath, [binLauncher, "demo"], {
    encoding: "utf8",
  });
  assert.ok(demoOut.includes("BUSTED"));
  assert.ok(demoOut.includes("VERIFIED"));
});

test("init --all in an external repo avoids npx --no-install E404 and dist/cli.js collisions", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "smr-foreign-init-"));
  try {
    execFileSync("git", ["init"], { cwd: tmpDir, stdio: "ignore" });
    // Foreign repo happens to have its own dist/cli.js and package.json
    fs.mkdirSync(path.join(tmpDir, "dist"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "dist", "cli.js"), "throw new Error('foreign cli invoked');\n", "utf8");
    fs.writeFileSync(path.join(tmpDir, "package.json"), JSON.stringify({ name: "my-app" }), "utf8");

    runCli(["init", "--all"], tmpDir);

    const mcpJson = JSON.parse(fs.readFileSync(path.join(tmpDir, ".mcp.json"), "utf8"));
    assert.deepEqual(mcpJson.mcpServers["show-me-the-receipts"], {
      command: "npx",
      args: ["-y", "github:lohyeulam-stack/show-me-the-receipts", "mcp"],
    });

    const preCommit = fs.readFileSync(path.join(tmpDir, ".git", "hooks", "pre-commit"), "utf8");
    assert.equal(preCommit.includes("./dist/cli.js"), false);
    assert.equal(preCommit.includes("--no-install git-receipts"), false);
    assert.ok(preCommit.includes("github:lohyeulam-stack/show-me-the-receipts hook git-pre-commit"));

    const claudeSettings = JSON.parse(fs.readFileSync(path.join(tmpDir, ".claude", "settings.json"), "utf8"));
    const preToolCmd = claudeSettings.hooks.PreToolUse[0].hooks[0].command;
    assert.equal(preToolCmd.includes("--no-install git-receipts"), false);
    assert.ok(preToolCmd.includes("github:lohyeulam-stack/show-me-the-receipts"));

    // Verify generated hook command actually runs cleanly in a repo with a local bundle
    fs.mkdirSync(path.join(tmpDir, "hooks"), { recursive: true });
    fs.copyFileSync(path.resolve(__dirname, "../hooks/cli.bundle.mjs"), path.join(tmpDir, "hooks", "cli.bundle.mjs"));
    fs.writeFileSync(path.join(tmpDir, "package.json"), JSON.stringify({ name: "git-receipts" }), "utf8");
    execSync(preToolCmd, {
      cwd: tmpDir,
      input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "npm test" } }),
      encoding: "utf8",
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
