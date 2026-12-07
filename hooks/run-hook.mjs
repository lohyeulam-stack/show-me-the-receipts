import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const hookType = process.argv[2];
if (!hookType) {
  process.exit(0);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = process.env.CLAUDE_PLUGIN_ROOT || process.env.PLUGIN_ROOT || path.resolve(here, "..");
const localCli = path.join(rootDir, "dist", "cli.js");
const bundledCli = path.join(rootDir, "hooks", "cli.bundle.mjs");

for (const candidate of [localCli, bundledCli]) {
  if (fs.existsSync(candidate)) {
    const res = spawnSync(process.execPath, [candidate, "hook", hookType], {
      stdio: "inherit",
    });
    process.exit(typeof res.status === "number" ? res.status : 0);
  }
}

// Fallback to locally or globally installed git-receipts without triggering network prompts
const bin = process.platform === "win32" ? "receipts.cmd" : "receipts";
const check = spawnSync(bin, ["--version"], { stdio: "ignore", shell: process.platform === "win32" });
if (check.status === 0) {
  const res = spawnSync(bin, ["hook", hookType], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  process.exit(typeof res.status === "number" ? res.status : 0);
}

process.exit(0);
