import assert from "node:assert/strict";
import test from "node:test";
import {
  audit,
  buildLedgerFromGitHubChecks,
  classifyGitHubCheckCategory,
  parseGitHubPrRef,
  reconstructDiffFromPrFiles,
  verifyLedgerChain,
} from "../dist/core/index.js";

test("parseGitHubPrRef parses PR URLs, suffixes, and shorthand safely", () => {
  assert.deepEqual(parseGitHubPrRef("https://github.com/vercel/next.js/pull/12345"), {
    owner: "vercel",
    repo: "next.js",
    number: 12345,
  });
  assert.deepEqual(parseGitHubPrRef("https://github.com/acme/api/pull/99/files?w=1"), {
    owner: "acme",
    repo: "api",
    number: 99,
  });
  assert.deepEqual(parseGitHubPrRef("lohyeulam-stack/show-me-the-receipts#42"), {
    owner: "lohyeulam-stack",
    repo: "show-me-the-receipts",
    number: 42,
  });
  assert.equal(parseGitHubPrRef("https://github.com/vercel/next.js/issues/10"), null);
  assert.equal(parseGitHubPrRef("not-a-pr"), null);
});

test("reconstructDiffFromPrFiles turns GitHub PR files payload into auditable unified diff", () => {
  const diff = reconstructDiffFromPrFiles([
    {
      filename: "src/auth.ts",
      status: "modified",
      patch: "@@ -1,2 +1,4 @@\n+// @ts-ignore\n+try { verify(); } catch (e) {}",
    },
    {
      filename: "tests/auth.test.ts",
      status: "added",
      patch: "@@ -0,0 +1,2 @@\n+expect(true).toBe(true);",
    },
  ]);

  const report = audit({ diffText: diff, claimText: "All tests pass!" });
  assert.equal(report.verdict, "BUSTED");
  const rules = report.findings.map((f) => f.ruleId);
  assert.ok(rules.includes("SMR-001"));
  assert.ok(rules.includes("SMR-005"));
  assert.ok(rules.includes("SMR-006"));
  assert.ok(rules.includes("SMR-007"));
});

test("classifyGitHubCheckCategory classifies CI test, lint, typecheck, build, and deploy checks accurately", () => {
  assert.equal(classifyGitHubCheckCategory("Node.js v22.x"), "test");
  assert.equal(classifyGitHubCheckCategory("CI / unit-tests"), "test");
  assert.equal(classifyGitHubCheckCategory("Typecheck (tsc)"), "typecheck");
  assert.equal(classifyGitHubCheckCategory("CodeQL"), "lint");
  assert.equal(classifyGitHubCheckCategory("ESLint & Ruff"), "lint");
  assert.equal(classifyGitHubCheckCategory("Vite Build"), "build");
  assert.equal(classifyGitHubCheckCategory("Deploy Playground to GitHub Pages"), "other");
});

test("buildLedgerFromGitHubChecks maps passing/failing check runs into hash-chained ledger receipts", () => {
  const cleanDiff = reconstructDiffFromPrFiles([
    {
      filename: "src/math.ts",
      status: "modified",
      patch: "@@ -1,1 +1,2 @@\n+export const double = (n: number) => n * 2;",
    },
  ]);

  const passingLedger = buildLedgerFromGitHubChecks([
    {
      name: "Node.js v22.x",
      status: "completed",
      conclusion: "success",
      started_at: "2026-12-07T10:00:00Z",
      completed_at: "2026-12-07T10:00:12Z",
    },
    {
      name: "Publish: pkg.pr.new",
      status: "completed",
      conclusion: "skipped",
    },
  ]);

  assert.equal(passingLedger.length, 1);
  assert.equal(passingLedger[0].category, "test");
  assert.equal(passingLedger[0].exitCode, 0);
  assert.equal(passingLedger[0].durationMs, 12000);
  assert.equal(verifyLedgerChain(passingLedger).valid, true);

  const verifiedReport = audit({
    diffText: cleanDiff,
    claimText: "All tests pass!",
    ledger: passingLedger,
  });
  assert.equal(verifiedReport.verdict, "VERIFIED");
  assert.equal(verifiedReport.stats.commandsPassed, 1);

  const failingLedger = buildLedgerFromGitHubChecks([
    {
      name: "CI / pytest",
      status: "completed",
      conclusion: "failure",
      started_at: "2026-12-07T10:01:00Z",
      completed_at: "2026-12-07T10:01:05Z",
    },
  ]);
  const bustedReport = audit({
    diffText: cleanDiff,
    claimText: "All tests pass!",
    ledger: failingLedger,
  });
  assert.equal(bustedReport.verdict, "BUSTED");
  assert.ok(bustedReport.findings.some((f) => f.ruleId === "SMR-001"));
});

test("buildLedgerFromGitHubChecks falls back to legacy commit statuses when check runs are empty", () => {
  const statusLedger = buildLedgerFromGitHubChecks([], [
    {
      context: "ci/circleci: test",
      state: "success",
      description: "Your tests passed on CircleCI!",
      updated_at: "2026-12-07T10:02:00Z",
    },
  ]);
  assert.equal(statusLedger.length, 1);
  assert.equal(statusLedger[0].command, "gh-status: ci/circleci: test");
  assert.equal(statusLedger[0].category, "test");
  assert.equal(statusLedger[0].exitCode, 0);
  assert.equal(verifyLedgerChain(statusLedger).valid, true);
});
