import assert from "node:assert/strict";
import test from "node:test";
import { detectLanguage, lexAddedLines, lexLine } from "../dist/core/index.js";

test("detectLanguage resolves extensions accurately", () => {
  assert.equal(detectLanguage("src/index.ts"), "ts");
  assert.equal(detectLanguage("hooks/run.mjs"), "js");
  assert.equal(detectLanguage("app/main.py"), "python");
  assert.equal(detectLanguage("pkg/srv.go"), "go");
  assert.equal(detectLanguage("src/lib.rs"), "rust");
  assert.equal(detectLanguage(".github/workflows/ci.yml"), "yaml");
  assert.equal(detectLanguage("README.md"), "markdown");
});

test("lexLine strips string payloads and regular comments while keeping directives", () => {
  const strSample = lexLine('const s = "expect(true).toBe(true) // @ts-ignore";', "ts");
  assert.equal(strSample.code, 'const s = "";');
  assert.equal(strSample.directiveComments.length, 0);

  const tsIgnore = lexLine("  // @ts-ignore legacy mismatch", "ts");
  assert.equal(tsIgnore.isPureComment, true);
  assert.deepEqual(tsIgnore.directiveComments, ["// @ts-ignore legacy mismatch"]);

  const pyIgnore = lexLine("x = foo()  # type: ignore[import-untyped]", "python");
  assert.equal(pyIgnore.code.trim(), "x = foo()");
  assert.equal(pyIgnore.directiveComments.length, 1);

  const regularComment = lexLine("// expect(true).toBe(true)", "ts");
  assert.equal(regularComment.isPureComment, true);
  assert.equal(regularComment.code, "");

  const regexLine = lexLine('const RE = /it\\.skip\\(/;', "ts");
  assert.equal(regexLine.code, "const RE = //;");

  const multi = lexAddedLines(
    [
      { line: 1, content: "const sample = `" },
      { line: 2, content: "expect(true).toBe(true)" },
      { line: 3, content: "`;" },
    ],
    "ts",
  );
  assert.equal(multi[1].lexed.insideStringOrComment, true);
  assert.equal(multi[1].lexed.code, "");
});
