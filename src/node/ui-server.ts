import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { audit } from "../core/audit.js";
import { runBenchmark } from "../core/benchmark.js";
import { renderMarkdownReceipt } from "../core/renderers/markdown.js";
import { renderThermalReceiptSvg } from "../core/renderers/svg.js";
import { renderTerminalReceipt } from "../core/renderers/terminal.js";
import { loadConfig } from "./config.js";
import { collectExistingFiles, getGitDiff, getRepoMetadata } from "./git.js";
import { readLedger, verifyLedgerFile } from "./ledger.js";

function findDocsDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "../../docs"),
    path.resolve(here, "../docs"),
    path.resolve(process.cwd(), "docs"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return path.resolve(here, "../../docs");
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

export function startUiServer(
  cwd: string,
  port = 4317,
): Promise<{ url: string; server: http.Server }> {
  const docsDir = findDocsDir();

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);

    if (reqUrl.pathname === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (reqUrl.pathname === "/api/health") {
      sendJson(res, 200, { ok: true, mode: "local-audit-studio", cwd });
      return;
    }

    if (reqUrl.pathname === "/api/live-audit") {
      let claimText = reqUrl.searchParams.get("claim") ?? "";
      const staged = reqUrl.searchParams.get("staged") === "1";

      if (req.method === "POST") {
        const body = await new Promise<string>((resolve) => {
          let raw = "";
          req.on("data", (c) => {
            raw += c;
          });
          req.on("end", () => resolve(raw));
        });
        try {
          const parsed = JSON.parse(body) as { claimText?: string };
          if (typeof parsed.claimText === "string") claimText = parsed.claimText;
        } catch {
          // ignore bad body
        }
      }

      const meta = getRepoMetadata(cwd);
      const { scope, diffText } = getGitDiff(cwd, { staged });
      const ledger = readLedger(cwd);
      const config = loadConfig(cwd);
      const existingFiles = collectExistingFiles(cwd, diffText, claimText);

      const report = audit({
        diffText,
        claimText: claimText || undefined,
        ledger,
        existingFiles,
        repoName: meta.repoName,
        branch: meta.branch,
        commitSha: meta.commitSha,
        scope,
        config,
      });

      sendJson(res, 200, {
        repoMeta: meta,
        scope,
        diffText,
        report,
        svg: renderThermalReceiptSvg(report),
        markdown: renderMarkdownReceipt(report),
        terminal: renderTerminalReceipt(report, { color: false }),
      });
      return;
    }

    if (reqUrl.pathname === "/api/ledger") {
      const entries = readLedger(cwd);
      const verification = verifyLedgerFile(cwd);
      sendJson(res, 200, { verification, entries });
      return;
    }

    if (reqUrl.pathname === "/api/bench") {
      sendJson(res, 200, runBenchmark());
      return;
    }

    // Serve static files from docsDir safely
    const safeRel = reqUrl.pathname === "/" ? "index.html" : reqUrl.pathname.replace(/^\/+/, "");
    const targetPath = path.resolve(docsDir, safeRel);
    if (!targetPath.startsWith(docsDir) || !fs.existsSync(targetPath)) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }

    const ext = path.extname(targetPath).toLowerCase();
    const mime =
      ext === ".html"
        ? "text/html; charset=utf-8"
        : ext === ".js" || ext === ".mjs"
          ? "application/javascript; charset=utf-8"
          : ext === ".svg"
            ? "image/svg+xml"
            : ext === ".css"
              ? "text/css; charset=utf-8"
              : "application/octet-stream";

    if (reqUrl.pathname === "/" || reqUrl.pathname === "/index.html") {
      let html = fs.readFileSync(targetPath, "utf8");
      if (!html.includes('name="smr-local-studio"')) {
        html = html.replace("</head>", '  <meta name="smr-local-studio" content="1" />\n</head>');
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }

    res.writeHead(200, { "Content-Type": mime });
    fs.createReadStream(targetPath).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      resolve({ url: `http://127.0.0.1:${port}`, server });
    });
  });
}
