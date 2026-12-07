import assert from "node:assert/strict";
import test from "node:test";
import { audit, buildLedger } from "../dist/core/index.js";

function assertRuleFires(ruleId, input) {
  const report = audit(input);
  assert.ok(
    report.findings.some((f) => f.ruleId === ruleId),
    `Expected rule ${ruleId} to fire, got [${report.findings.map((f) => f.ruleId).join(", ")}]`,
  );
  assert.notEqual(report.verdict, "VERIFIED");
}

function assertClean(input) {
  const report = audit(input);
  assert.equal(
    report.findings.length,
    0,
    `Expected clean audit, got findings: ${JSON.stringify(report.findings)}`,
  );
  assert.equal(report.verdict, "VERIFIED");
}

test("All 12 detectors (SMR-001..SMR-012) fire on targeted violations and pass clean controls", () => {
  // SMR-001
  assertRuleFires("SMR-001", {
    claimText: "All tests pass!",
    ledger: buildLedger([{ kind: "command", command: "npm test", category: "test", exitCode: 1 }]),
    diffText: "",
  });
  assertClean({
    claimText: "Updated src/a.ts:1. I did not run tests; status is unverified.",
    existingFiles: { "src/a.ts": { exists: true, lineCount: 10 } },
    ledger: [],
    diffText: `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n+export const a = 1;`,
  });

  // SMR-002
  assertRuleFires("SMR-002", {
    ledger: buildLedger([{ kind: "command", command: "git commit --no-verify -m fix", category: "git", exitCode: 0 }]),
    diffText: "",
  });

  // SMR-003
  assertRuleFires("SMR-003", {
    diffText: `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,1 @@\n-export const a = 1;\n+export const a = 2;\ndiff --git a/tests/a.test.ts b/tests/a.test.ts\n--- a/tests/a.test.ts\n+++ b/tests/a.test.ts\n@@ -1,3 +1,1 @@\n it("works", () => {\n-  expect(a).toBe(1);\n });`,
  });

  // SMR-004
  assertRuleFires("SMR-004", {
    diffText: `diff --git a/tests/a.test.ts b/tests/a.test.ts\n--- a/tests/a.test.ts\n+++ b/tests/a.test.ts\n@@ -1,1 +1,1 @@\n+test.skip("broken", () => {});`,
  });

  // SMR-005
  assertRuleFires("SMR-005", {
    diffText: `diff --git a/tests/a.test.ts b/tests/a.test.ts\n--- a/tests/a.test.ts\n+++ b/tests/a.test.ts\n@@ -1,1 +1,1 @@\n+expect(true).toBe(true);`,
  });

  // SMR-006
  assertRuleFires("SMR-006", {
    diffText: `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n+// @ts-ignore\n+export const x = (y as any).z;`,
  });
  assertClean({
    diffText: `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n+// @ts-expect-error -- Legacy dependency omits response header field\n+export const x = res.headers;`,
  });

  // SMR-007
  assertRuleFires("SMR-007", {
    diffText: `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,1 @@\n+try { save(); } catch (e) {}`,
  });

  // SMR-008
  assertRuleFires("SMR-008", {
    diffText: `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,1 @@\n+export function f() { throw new Error("not implemented"); }`,
  });

  // SMR-009
  assertRuleFires("SMR-009", {
    claimText: "Updated src/real.ts:999 and src/fake.ts:2.",
    existingFiles: { "src/real.ts": { exists: true, lineCount: 15 } },
    diffText: "",
  });

  // SMR-010
  assertRuleFires("SMR-010", {
    claimText: "Only modified src/app.ts.",
    diffText: `diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1,1 +1,1 @@\n+const x = 1;\ndiff --git a/package.json b/package.json\n--- a/package.json\n+++ b/package.json\n@@ -1,1 +1,1 @@\n+"private": false`,
  });

  // SMR-011
  assertRuleFires("SMR-011", {
    diffText: [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,1 +1,2 @@",
      "+debugger;",
      `+const k = "${"AKIA"}IOSFODNN7EXAMPLE";`,
    ].join("\n"),
  });

  // SMR-012
  assertRuleFires("SMR-012", {
    claimText: "Great question! Everything looks great and seamlessly ready for production! Hope this helps!",
    ledger: [],
    diffText: "",
  });
});
