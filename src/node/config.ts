import fs from "node:fs";
import path from "node:path";
import type { ReceiptsConfig, RuleId } from "../core/types.js";

const DEFAULT_CONFIG: ReceiptsConfig = {
  disabledRules: [],
  allowRules: [],
  failOn: "critical",
  strictClaimMode: false,
  ignorePaths: ["dist/**", "action/**", "hooks/cli.bundle.mjs", "docs/assets/**"],
};

export function loadConfig(cwd: string): ReceiptsConfig {
  const configPath = path.join(cwd, ".receiptsrc.json");
  if (!fs.existsSync(configPath)) {
    return { ...DEFAULT_CONFIG };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, "utf8")) as Partial<ReceiptsConfig>;
    return {
      disabledRules: Array.isArray(raw.disabledRules) ? (raw.disabledRules as RuleId[]) : [],
      allowRules: Array.isArray(raw.allowRules) ? (raw.allowRules as RuleId[]) : [],
      failOn: raw.failOn ?? DEFAULT_CONFIG.failOn,
      strictClaimMode: Boolean(raw.strictClaimMode),
      ignorePaths: Array.isArray(raw.ignorePaths) ? raw.ignorePaths : DEFAULT_CONFIG.ignorePaths,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function defaultConfigJson(): string {
  return `${JSON.stringify(
    {
      $schema: "https://raw.githubusercontent.com/lohyeulam-stack/show-me-the-receipts/main/schema.json",
      failOn: "critical",
      strictClaimMode: false,
      disabledRules: [],
      ignorePaths: ["dist/**", "action/**", "hooks/cli.bundle.mjs", "docs/assets/**"],
    },
    null,
    2,
  )}\n`;
}
