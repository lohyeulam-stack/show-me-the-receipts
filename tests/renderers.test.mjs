import assert from "node:assert/strict";
import test from "node:test";
import {
  audit,
  PLAYGROUND_PRESETS,
  PR_COMMENT_MARKER,
  renderMarkdownReceipt,
  renderSarif,
  renderTerminalReceipt,
  renderThermalReceiptSvg,
} from "../dist/core/index.js";

test("All 4 renderers produce valid, escaped, structured outputs", () => {
  const report = audit({
    ...PLAYGROUND_PRESETS[0].input,
    repoName: 'acme/<weird>&"repo"',
  });

  const term = renderTerminalReceipt(report, { color: false });
  assert.ok(term.includes("SHOW ME THE RECEIPTS"));
  assert.ok(term.includes("BUSTED"));
  assert.ok(term.includes("SMR-001"));

  const svg = renderThermalReceiptSvg(report);
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.endsWith("</svg>"));
  assert.ok(svg.includes("BUSTED"));
  assert.ok(!svg.includes("<weird>"), "SVG must XML-escape dynamic repo names");
  assert.ok(svg.includes("&lt;weird&gt;"));

  const md = renderMarkdownReceipt(report);
  assert.ok(md.startsWith(PR_COMMENT_MARKER));
  assert.ok(md.includes("### 🚨 Show Me The Receipts"));
  assert.ok(md.includes("| Rule | Severity |"));

  const sarif = JSON.parse(renderSarif(report));
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs.length, 1);
  assert.equal(sarif.runs[0].tool.driver.rules.length, 12);
  assert.ok(sarif.runs[0].results.length > 0);
});
