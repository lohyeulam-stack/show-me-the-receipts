import assert from "node:assert/strict";
import test from "node:test";
import { audit, parseGitHubPrRef, reconstructDiffFromPrFiles } from "../dist/core/index.js";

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
