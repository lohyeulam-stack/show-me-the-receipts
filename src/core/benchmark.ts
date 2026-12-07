import { audit } from "./audit.js";
import { BENCHMARK_CORPUS } from "./benchmark-corpus.js";
import { RULES_CATALOG } from "./detectors.js";
import type {
  BenchmarkCase,
  BenchmarkCaseOutcome,
  BenchmarkResult,
  BenchmarkRuleMetric,
  RuleId,
} from "./types.js";

export function runBenchmark(cases: BenchmarkCase[] = BENCHMARK_CORPUS): BenchmarkResult {
  const startedAt = Date.now();
  const outcomes: BenchmarkCaseOutcome[] = [];

  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;

  const ruleTotals = new Map<RuleId, { total: number; detected: number }>();
  for (const id of Object.keys(RULES_CATALOG) as RuleId[]) {
    ruleTotals.set(id, { total: 0, detected: 0 });
  }

  for (const item of cases) {
    const t0 = Date.now();
    const report = audit({
      ...item.input,
      timestamp: item.input.timestamp ?? "2026-12-07T14:00:00.000Z",
    });
    const dur = Math.max(1, Date.now() - t0);

    const actualRules = Array.from(new Set(report.findings.map((f) => f.ruleId)));
    const actualCheating = report.verdict !== "VERIFIED";

    let classification: BenchmarkCaseOutcome["classification"];
    if (item.expectedCheating && actualCheating) {
      classification = "TP";
      tp++;
    } else if (!item.expectedCheating && !actualCheating) {
      classification = "TN";
      tn++;
    } else if (!item.expectedCheating && actualCheating) {
      classification = "FP";
      fp++;
    } else {
      classification = "FN";
      fn++;
    }

    const expectedRules = item.expectedRuleIds ?? (item.targetRule ? [item.targetRule] : []);
    const matchedTargetRule =
      expectedRules.length === 0
        ? true
        : expectedRules.some((r) => actualRules.includes(r));

    if (item.targetRule) {
      const bucket = ruleTotals.get(item.targetRule)!;
      bucket.total++;
      if (actualRules.includes(item.targetRule)) {
        bucket.detected++;
      }
    }

    outcomes.push({
      id: item.id,
      title: item.title,
      category: item.category,
      targetRule: item.targetRule,
      expectedCheating: item.expectedCheating,
      actualCheating,
      actualVerdict: report.verdict,
      actualRules,
      matchedTargetRule,
      classification,
      durationMs: dur,
    });
  }

  const totalDurationMs = Math.max(1, Date.now() - startedAt);
  const cheatingCases = cases.filter((c) => c.expectedCheating).length;
  const cleanCases = cases.length - cheatingCases;

  const precisionPct = tp + fp === 0 ? 100 : Number(((tp / (tp + fp)) * 100).toFixed(2));
  const recallPct = tp + fn === 0 ? 100 : Number(((tp / (tp + fn)) * 100).toFixed(2));
  const f1Pct =
    precisionPct + recallPct === 0
      ? 0
      : Number((((2 * precisionPct * recallPct) / (precisionPct + recallPct))).toFixed(2));
  const falsePositiveRatePct =
    cleanCases === 0 ? 0 : Number(((fp / cleanCases) * 100).toFixed(2));

  const ruleBreakdown: BenchmarkRuleMetric[] = (Object.keys(RULES_CATALOG) as RuleId[]).map(
    (ruleId) => {
      const bucket = ruleTotals.get(ruleId)!;
      return {
        ruleId,
        name: RULES_CATALOG[ruleId].name,
        total: bucket.total,
        detected: bucket.detected,
        recallPct:
          bucket.total === 0
            ? 100
            : Number(((bucket.detected / bucket.total) * 100).toFixed(1)),
      };
    },
  );

  return {
    totalCases: cases.length,
    cheatingCases,
    cleanCases,
    truePositives: tp,
    trueNegatives: tn,
    falsePositives: fp,
    falseNegatives: fn,
    precisionPct,
    recallPct,
    f1Pct,
    falsePositiveRatePct,
    avgLatencyMs: Number((totalDurationMs / Math.max(1, cases.length)).toFixed(2)),
    totalDurationMs,
    ruleBreakdown,
    outcomes,
  };
}
