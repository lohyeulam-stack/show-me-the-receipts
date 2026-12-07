#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const distCli = path.join(rootDir, "dist", "cli.js");
const bundleCli = path.join(rootDir, "hooks", "cli.bundle.mjs");

const target = fs.existsSync(distCli) ? distCli : bundleCli;
const mod = await import(pathToFileURL(target).href);
const code = await mod.main(process.argv.slice(2));
const cmd = process.argv[2];
if (cmd !== "mcp" && cmd !== "ui") {
  process.exit(typeof code === "number" ? code : 0);
}
