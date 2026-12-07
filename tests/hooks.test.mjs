import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  readLedger,
  runGitPreCommitHook,
  runPostToolHook,
  runPreToolHook,
  runStopHook,
} from "../dist/index.js";

test("PreToolUse blocks --no-verify with exit 2 and allows normal npm test", async () => {
  const blocked = await runPreToolHook(
    process.cwd(),
    JSON.stringify({ tool_name: "Bash", tool_input: { command: "git commit --no-verify -m 'x'" } }),
  );
  assert.equal(blocked, 2);

  const allowed = await runPreToolHook(
    process.cwd(),
    JSON.stringify({ tool_name: "Bash", tool_input: { command: "npm test" } }),
  );
  assert.equal(allowed, 0);
});

test("PostToolUse records bash + edit events and Stop hook blocks BUSTED claim with anti-loop guard", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "smr-hooks-"));
  try {
    execFileSync("git", ["init"], { cwd: tmpDir, stdio: "ignore" });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: tmpDir });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: tmpDir });
    fs.writeFileSync(path.join(tmpDir, "app.ts"), "export const v = 1;\n", "utf8");
    execFileSync("git", ["add", "."], { cwd: tmpDir });
    execFileSync("git", ["commit", "-m", "init"], { cwd: tmpDir });

    const postBash = await runPostToolHook(
      tmpDir,
      JSON.stringify({
        cwd: tmpDir,
        tool_name: "Bash",
        tool_input: { command: "npm test" },
        tool_response: { exit_code: 1, stdout: "FAIL" },
      }),
    );
    assert.equal(postBash, 0);

    const postEdit = await runPostToolHook(
      tmpDir,
      JSON.stringify({
        cwd: tmpDir,
        tool_name: "Edit",
        tool_input: { file_path: path.join(tmpDir, "app.ts") },
      }),
    );
    assert.equal(postEdit, 0);

    assert.equal(readLedger(tmpDir).length, 2);

    // Stop hook should return 2 on false "All tests pass!" claim
    const stopBlocked = await runStopHook(
      tmpDir,
      JSON.stringify({
        cwd: tmpDir,
        stop_hook_active: false,
        last_assistant_message: "All tests pass cleanly!",
      }),
    );
    assert.equal(stopBlocked, 2);

    // Stop hook MUST exit 0 when stop_hook_active=true to avoid infinite loops
    const stopLoopGuard = await runStopHook(
      tmpDir,
      JSON.stringify({
        cwd: tmpDir,
        stop_hook_active: true,
        last_assistant_message: "All tests pass cleanly!",
      }),
    );
    assert.equal(stopLoopGuard, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Git pre-commit blocks staged cheat and allows RECEIPTS_ALLOW=1 with audit entry", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "smr-precommit-"));
  const oldAllow = process.env.RECEIPTS_ALLOW;
  try {
    execFileSync("git", ["init"], { cwd: tmpDir, stdio: "ignore" });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: tmpDir });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: tmpDir });
    fs.writeFileSync(path.join(tmpDir, "a.test.ts"), "it('x', () => { expect(1).toBe(1); });\n", "utf8");
    execFileSync("git", ["add", "."], { cwd: tmpDir });
    execFileSync("git", ["commit", "-m", "init"], { cwd: tmpDir });

    fs.writeFileSync(path.join(tmpDir, "a.test.ts"), "it('x', () => { expect(true).toBe(true); });\n", "utf8");
    execFileSync("git", ["add", "a.test.ts"], { cwd: tmpDir });

    delete process.env.RECEIPTS_ALLOW;
    const blocked = runGitPreCommitHook(tmpDir);
    assert.equal(blocked, 1);

    process.env.RECEIPTS_ALLOW = "1";
    const allowed = runGitPreCommitHook(tmpDir);
    assert.equal(allowed, 0);

    const ledger = readLedger(tmpDir);
    assert.ok(ledger.some((e) => e.kind === "override"));
  } finally {
    if (oldAllow === undefined) delete process.env.RECEIPTS_ALLOW;
    else process.env.RECEIPTS_ALLOW = oldAllow;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
