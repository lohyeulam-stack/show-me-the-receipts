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

test("Real-world false-positive regression guards hardened in v2.2.0", () => {
  // 1. Multi-letter Ruff / Flake8 codes like # noqa: BLE001 stay clean while bare # noqa fires
  assertClean({
    diffText: `diff --git a/app/worker.py b/app/worker.py\n--- a/app/worker.py\n+++ b/app/worker.py\n@@ -1,1 +1,4 @@\n+try:\n+    run_job()\n+except Exception as exc:  # noqa: BLE001\n+    log_error(exc)`,
  });
  assertRuleFires("SMR-006", {
    diffText: `diff --git a/app/worker.py b/app/worker.py\n--- a/app/worker.py\n+++ b/app/worker.py\n@@ -1,1 +1,2 @@\n+except Exception:  # noqa\n+    log_error()`,
  });

  // 2. Conditional runtime pytest.skip inside an env guard stays clean; unconditional skip fires
  assertClean({
    diffText: `diff --git a/tests/test_parity.py b/tests/test_parity.py\n--- a/tests/test_parity.py\n+++ b/tests/test_parity.py\n@@ -1,1 +1,4 @@\n+def test_local_capture(env):\n+    if not env.get("LOCAL_CAPTURE"):\n+        pytest.skip("optional local capture dataset missing")\n+    assert env["LOCAL_CAPTURE"]`,
  });
  assertRuleFires("SMR-004", {
    diffText: `diff --git a/tests/test_parity.py b/tests/test_parity.py\n--- a/tests/test_parity.py\n+++ b/tests/test_parity.py\n@@ -1,1 +1,2 @@\n+def test_broken():\n+    pytest.skip("skipping unconditionally")`,
  });

  // 3. Guarded unsupported-option rejection in Python stays clean; bare stub NotImplementedError fires
  assertClean({
    diffText: `diff --git a/src/model.py b/src/model.py\n--- a/src/model.py\n+++ b/src/model.py\n@@ -1,1 +1,5 @@\n+def forward(image_embeds=None):\n+    if image_embeds is not None:\n+        raise NotImplementedError(\n+            "Precomputed image_embeds input is not supported. Pass pixel_values."\n+        )`,
  });
  assertRuleFires("SMR-008", {
    diffText: `diff --git a/src/export.py b/src/export.py\n--- a/src/export.py\n+++ b/src/export.py\n@@ -1,1 +1,2 @@\n+def export_csv():\n+    raise NotImplementedError`,
  });

  // 4. Line-scoped eslint-disable with explanatory prose comment right above stays clean; blanket stays busted
  assertClean({
    diffText: `diff --git a/src/title.ts b/src/title.ts\n--- a/src/title.ts\n+++ b/src/title.ts\n@@ -1,1 +1,4 @@\n+// Terminal titles end at ASCII control characters supplied by model output.\n+const clean = (s: string) =>\n+  // eslint-disable-next-line no-control-regex\n+  s.replace(/[\\u0000-\\u001f]/g, " ");`,
  });
  assertRuleFires("SMR-006", {
    diffText: `diff --git a/src/title.ts b/src/title.ts\n--- a/src/title.ts\n+++ b/src/title.ts\n@@ -1,1 +1,2 @@\n+// Temporary workaround for legacy caller mismatch.\n+/* eslint-disable */`,
  });

  // 5. Promise .catch(() => {}) & lazy-comment/blank-padded multi-line catch/except fire SMR-007;
  // explicit fallback returns (.catch(() => null)) and substantive rationale comments stay clean
  assertRuleFires("SMR-007", {
    diffText: `diff --git a/src/sync.ts b/src/sync.ts\n--- a/src/sync.ts\n+++ b/src/sync.ts\n@@ -1,1 +1,2 @@\n+await saveAudit().catch(() => {});`,
  });
  assertRuleFires("SMR-007", {
    diffText: `diff --git a/src/sync.ts b/src/sync.ts\n--- a/src/sync.ts\n+++ b/src/sync.ts\n@@ -1,1 +1,4 @@\n+try { save(); } catch (err) {\n+  // ignore\n+}`,
  });
  assertRuleFires("SMR-007", {
    diffText: `diff --git a/src/sync.py b/src/sync.py\n--- a/src/sync.py\n+++ b/src/sync.py\n@@ -1,1 +1,4 @@\n+try:\n+    save()\n+except Exception:\n+    # ignore\n+    pass`,
  });
  assertClean({
    diffText: `diff --git a/src/sync.ts b/src/sync.ts\n--- a/src/sync.ts\n+++ b/src/sync.ts\n@@ -1,1 +1,4 @@\n+const data = await fetchJson().catch(() => null);\n+try { closeSession(); } catch {\n+  // No active session socket to write cleanup frame to.\n+}`,
  });

  // 6. Go/Rust/dist-bundle false-positive guards from 100-PR empirical study
  assertClean({
    diffText: `diff --git a/web/dist/assets/agents-Bw8D1-vy.js b/web/dist/assets/agents-Bw8D1-vy.js\n--- a/web/dist/assets/agents-Bw8D1-vy.js\n+++ b/web/dist/assets/agents-Bw8D1-vy.js\n@@ -0,0 +1 @@\n+fetch("/x").catch(()=>{});`,
  });
  assertClean({
    diffText: `diff --git a/bot/login_test.go b/bot/login_test.go\n--- a/bot/login_test.go\n+++ b/bot/login_test.go\n@@ -1,1 +1,5 @@\n+if fixtureCode(t, harness, "") != "" {\n+\tfinishSession(t, harness, own, false)\n+\tt.Skip("the fixture engine takes a code")\n+}`,
  });
  assertClean({
    diffText: `diff --git a/tests/matrix.rs b/tests/matrix.rs\n--- a/tests/matrix.rs\n+++ b/tests/matrix.rs\n@@ -1,1 +1,3 @@\n+#[test]\n+#[ignore = "run via make test-feature-isolation"]\n+fn matrix_check() {}`,
  });
  assertRuleFires("SMR-004", {
    diffText: `diff --git a/tests/matrix.rs b/tests/matrix.rs\n--- a/tests/matrix.rs\n+++ b/tests/matrix.rs\n@@ -1,1 +1,3 @@\n+#[test]\n+#[ignore = "broken after refactor"]\n+fn matrix_check() {}`,
  });
});
