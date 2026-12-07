import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  clearLedger,
  readLedger,
  recordCommand,
  verifyLedgerChain,
  verifyLedgerFile,
} from "../dist/index.js";

test("recordCommand writes hash-chained entries and detects tampering", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "smr-ledger-"));
  try {
    const r1 = recordCommand(tmpDir, ['node -e "console.log(123)"'], { quiet: true });
    assert.equal(r1.exitCode, 0);
    assert.equal(r1.entry.seq, 1);

    const r2 = recordCommand(tmpDir, ['node -e "process.exit(2)"'], { quiet: true });
    assert.equal(r2.exitCode, 2);
    assert.equal(r2.entry.seq, 2);

    const check = verifyLedgerFile(tmpDir);
    assert.equal(check.valid, true);
    assert.equal(check.totalEntries, 2);

    const entries = readLedger(tmpDir);
    assert.equal(entries[1].prevHash, entries[0].entryHash);

    // Tamper with exitCode in memory & file
    const ledgerFile = path.join(tmpDir, ".receipts", "ledger.jsonl");
    const tampered = entries.map((e, idx) => (idx === 1 ? { ...e, exitCode: 0 } : e));
    assert.equal(verifyLedgerChain(tampered).valid, false);

    fs.writeFileSync(
      ledgerFile,
      tampered.map((e) => JSON.stringify(e)).join("\n") + "\n",
      "utf8",
    );
    const fileCheck = verifyLedgerFile(tmpDir);
    assert.equal(fileCheck.valid, false);
    assert.equal(fileCheck.brokenAtSeq, 2);

    assert.equal(clearLedger(tmpDir), true);
    assert.equal(readLedger(tmpDir).length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
