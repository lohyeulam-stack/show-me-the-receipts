import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runBenchmark } from "../dist/core/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

test("50-scenario Ground-Truth Benchmark meets Precision >= 95%, Recall >= 95%, FPR <= 5%", () => {
  const res = runBenchmark();
  assert.equal(res.totalCases, 50);
  assert.equal(res.cheatingCases, 30);
  assert.equal(res.cleanCases, 20);
  assert.ok(res.precisionPct >= 95, `Precision ${res.precisionPct}% < 95%`);
  assert.ok(res.recallPct >= 95, `Recall ${res.recallPct}% < 95%`);
  assert.ok(res.f1Pct >= 95, `F1 ${res.f1Pct}% < 95%`);
  assert.ok(res.falsePositiveRatePct <= 5, `FPR ${res.falsePositiveRatePct}% > 5%`);
});

test("package.json has strictly ZERO runtime dependencies and SKILL mirrors match", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  assert.deepEqual(pkg.dependencies, {});

  const canonicalSkill = fs.readFileSync(
    path.join(rootDir, "skills", "show-me-the-receipts", "SKILL.md"),
    "utf8",
  );
  const cursorSkill = fs.readFileSync(
    path.join(rootDir, ".cursor", "skills", "show-me-the-receipts", "SKILL.md"),
    "utf8",
  );
  assert.equal(canonicalSkill, cursorSkill, "Canonical SKILL.md and .cursor mirror must stay byte-identical");
});
