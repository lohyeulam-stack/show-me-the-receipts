import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function runTsc() {
  const tscJs = path.join(rootDir, "node_modules", "typescript", "bin", "tsc");
  if (fs.existsSync(tscJs)) {
    execFileSync(process.execPath, [tscJs, "-p", path.join(rootDir, "tsconfig.json")], {
      cwd: rootDir,
      stdio: "inherit",
    });
    return;
  }
  const binName = process.platform === "win32" ? "tsc.cmd" : "tsc";
  execFileSync(binName, ["-p", path.join(rootDir, "tsconfig.json")], {
    cwd: rootDir,
    stdio: "inherit",
  });
}

function ensureCliExecutable() {
  const cliPath = path.join(rootDir, "dist", "cli.js");
  if (!fs.existsSync(cliPath)) {
    throw new Error("Expected dist/cli.js to exist after tsc compilation");
  }
  const content = fs.readFileSync(cliPath, "utf8");
  const normalized = content.startsWith("#!/usr/bin/env node")
    ? content
    : `#!/usr/bin/env node\n${content}`;
  fs.writeFileSync(cliPath, normalized, "utf8");
  try {
    fs.chmodSync(cliPath, 0o755);
    const binLauncher = path.join(rootDir, "bin", "cli.mjs");
    if (fs.existsSync(binLauncher)) {
      fs.chmodSync(binLauncher, 0o755);
    }
  } catch {
    // chmod may be a no-op on Windows
  }
}

async function bundleBrowserAndAction() {
  const docsAssetsDir = path.join(rootDir, "docs", "assets");
  const actionDir = path.join(rootDir, "action");
  fs.mkdirSync(docsAssetsDir, { recursive: true });
  fs.mkdirSync(actionDir, { recursive: true });

  await build({
    entryPoints: [path.join(rootDir, "src", "action", "github-action.ts")],
    outfile: path.join(actionDir, "index.mjs"),
    bundle: true,
    platform: "node",
    target: "node20",
    format: "esm",
    sourcemap: false,
    minify: false,
    banner: {
      js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
    },
  });

  await build({
    entryPoints: [path.join(rootDir, "src", "cli.ts")],
    outfile: path.join(rootDir, "hooks", "cli.bundle.mjs"),
    bundle: true,
    platform: "node",
    target: "node20",
    format: "esm",
    sourcemap: false,
    minify: true,
    banner: {
      js: '#!/usr/bin/env node\nimport { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
    },
  });

  await build({
    entryPoints: [path.join(rootDir, "src", "browser", "playground-engine.ts")],
    outfile: path.join(docsAssetsDir, "engine.browser.js"),
    bundle: true,
    platform: "browser",
    target: ["es2022"],
    format: "esm",
    sourcemap: false,
    minify: true,
  });
}

async function main() {
  const distDir = path.join(rootDir, "dist");
  fs.rmSync(distDir, { recursive: true, force: true });

  runTsc();
  ensureCliExecutable();
  await bundleBrowserAndAction();

  console.log("Build completed: dist/cli.js, dist/index.js, action/index.mjs, hooks/cli.bundle.mjs, docs/assets/engine.browser.js");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
