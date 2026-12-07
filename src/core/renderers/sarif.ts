import { RULES_CATALOG } from "../detectors.js";
import type { ReceiptReport, RuleId, Severity } from "../types.js";

function toSarifLevel(severity: Severity): "error" | "warning" | "note" {
  switch (severity) {
    case "critical":
    case "high":
      return "error";
    case "medium":
      return "warning";
    case "low":
      return "note";
  }
}

export function renderSarif(report: ReceiptReport): string {
  const allRules = (Object.keys(RULES_CATALOG) as RuleId[]).map((ruleId) => {
    const meta = RULES_CATALOG[ruleId];
    return {
      id: meta.id,
      name: meta.name.replace(/[^A-Za-z0-9]/g, ""),
      shortDescription: { text: meta.name },
      fullDescription: { text: meta.description },
      help: {
        text: `${meta.description} Fix: ${meta.fixHint}`,
      },
      defaultConfiguration: {
        level: toSarifLevel(meta.defaultSeverity),
      },
      properties: {
        tags: ["ai-verification", "proof-of-work", "receipts"],
        severity: meta.defaultSeverity,
      },
    };
  });

  const results = report.findings.map((f) => ({
    ruleId: f.ruleId,
    level: toSarifLevel(f.severity),
    message: {
      text: `${f.message} (Evidence: ${f.evidence})`,
    },
    locations: f.file
      ? [
          {
            physicalLocation: {
              artifactLocation: {
                uri: f.file,
              },
              region: f.line
                ? {
                    startLine: f.line,
                  }
                : undefined,
            },
          },
        ]
      : [],
    properties: {
      receiptId: report.receiptId,
      severity: f.severity,
      remediation: f.remediation,
    },
  }));

  const sarif = {
    $schema:
      "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "Show Me The Receipts",
            semanticVersion: "2.0.0",
            informationUri: "https://github.com/lohyeulam-stack/show-me-the-receipts",
            rules: allRules,
          },
        },
        results,
        properties: {
          receiptId: report.receiptId,
          verdict: report.verdict,
          trustScore: report.trustScore,
          digest: report.digest,
        },
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}
