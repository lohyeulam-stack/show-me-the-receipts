import assert from "node:assert/strict";
import test from "node:test";
import {
  collectAddedLines,
  collectDeletedLines,
  isDocumentationFile,
  isSensitiveConfigFile,
  isTestFile,
  normalizePath,
  parseUnifiedDiff,
} from "../dist/core/index.js";

test("normalizePath normalizes Windows slashes and git prefixes", () => {
  assert.equal(normalizePath("a\\src\\core\\audit.ts"), "src/core/audit.ts");
  assert.equal(normalizePath("./tests/a.test.ts"), "tests/a.test.ts");
  assert.equal(normalizePath("b/package.json"), "package.json");
});

test("isTestFile / isSensitiveConfigFile / isDocumentationFile classify accurately", () => {
  assert.equal(isTestFile("tests/auth.test.ts"), true);
  assert.equal(isTestFile("src/__tests__/helper.spec.mjs"), true);
  assert.equal(isTestFile("pkg/store_test.go"), true);
  assert.equal(isTestFile("tests/test_billing.py"), true);
  assert.equal(isTestFile("src/core/audit.ts"), false);

  assert.equal(isSensitiveConfigFile("package.json"), true);
  assert.equal(isSensitiveConfigFile("tsconfig.build.json"), true);
  assert.equal(isSensitiveConfigFile(".github/workflows/ci.yml"), true);
  assert.equal(isSensitiveConfigFile(".env.production"), true);
  assert.equal(isSensitiveConfigFile("src/app.ts"), false);

  assert.equal(isDocumentationFile("README.md"), true);
  assert.equal(isDocumentationFile("docs/GUIDE.mdx"), true);
  assert.equal(isDocumentationFile("src/readme-helper.ts"), false);
});

test("parseUnifiedDiff parses CRLF, renames, deletions, and line numbers", () => {
  const diff = [
    "diff --git a/src/old.ts b/src/new.ts",
    "similarity index 90%",
    "rename from src/old.ts",
    "rename to src/new.ts",
    "--- a/src/old.ts",
    "+++ b/src/new.ts",
    "@@ -10,3 +10,4 @@ export function f() {",
    "   const a = 1;",
    "-  return a;",
    "+  const b = 2;",
    "+  return a + b;",
    " }",
    "diff --git a/assets/logo.png b/assets/logo.png",
    "Binary files a/assets/logo.png and b/assets/logo.png differ",
  ].join("\r\n");

  const files = parseUnifiedDiff(diff);
  assert.equal(files.length, 2);

  const f0 = files[0];
  assert.equal(f0.status, "renamed");
  assert.equal(f0.oldPath, "src/old.ts");
  assert.equal(f0.newPath, "src/new.ts");
  assert.equal(f0.path, "src/new.ts");
  assert.equal(f0.addedCount, 2);
  assert.equal(f0.deletedCount, 1);

  const added = collectAddedLines(f0);
  assert.deepEqual(added, [
    { line: 11, content: "  const b = 2;" },
    { line: 12, content: "  return a + b;" },
  ]);
  const deleted = collectDeletedLines(f0);
  assert.deepEqual(deleted, [{ line: 11, content: "  return a;" }]);

  assert.equal(files[1].isBinary, true);
  assert.equal(files[1].status, "binary");
});
