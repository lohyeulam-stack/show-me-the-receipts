import { audit } from "../core/audit.js";
import { renderMarkdownReceipt } from "../core/renderers/markdown.js";
import { renderSarif } from "../core/renderers/sarif.js";
import { renderThermalReceiptSvg } from "../core/renderers/svg.js";
import { renderTerminalReceipt } from "../core/renderers/terminal.js";
import { loadConfig } from "./config.js";
import { collectExistingFiles, getGitDiff, getRepoMetadata } from "./git.js";
import { fetchAndAuditGitHubPr } from "./github-pr.js";
import { readLedger, recordCommand, verifyLedgerFile } from "./ledger.js";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const MCP_TOOLS = [
  {
    name: "receipts_run_verified",
    description:
      "Execute a test, build, lint, or typecheck command in the workspace and record its real exit code and SHA-256 output hashes into the cryptographic .receipts/ledger.jsonl.",
    inputSchema: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "Shell command to execute and record (e.g. 'npm test', 'pytest', 'npm run typecheck').",
        },
        cwd: {
          type: "string",
          description: "Optional working directory (defaults to server workspace).",
        },
      },
      required: ["command"],
    },
  },
  {
    name: "receipts_audit_diff",
    description:
      "Run deterministic anti-cheating and proof-of-work forensic audit on the git diff, execution ledger, and optional completion claim text.",
    inputSchema: {
      type: "object",
      properties: {
        staged: { type: "boolean", description: "Audit staged changes only instead of working tree + staged." },
        range: { type: "string", description: "Optional git diff range such as HEAD~1..HEAD." },
        claimText: { type: "string", description: "Agent completion message or PR summary to verify against real evidence." },
        cwd: { type: "string" },
      },
    },
  },
  {
    name: "receipts_verify_claims",
    description:
      "Verify an agent's final summary or report claims (test pass claims, file paths, line numbers, AI slop density) against repository files and command receipts.",
    inputSchema: {
      type: "object",
      properties: {
        claimText: { type: "string", description: "Text containing claims and file/line citations to verify." },
        diffText: { type: "string", description: "Optional unified diff text; defaults to live git diff if omitted." },
        cwd: { type: "string" },
      },
      required: ["claimText"],
    },
  },
  {
    name: "receipts_generate",
    description:
      "Generate a formatted verification receipt (terminal ASCII, standalone thermal SVG, PR markdown, or SARIF 2.1.0 JSON) for the workspace.",
    inputSchema: {
      type: "object",
      properties: {
        format: {
          type: "string",
          enum: ["terminal", "markdown", "svg", "sarif", "json"],
          description: "Output receipt format.",
        },
        claimText: { type: "string" },
        staged: { type: "boolean" },
        cwd: { type: "string" },
      },
    },
  },
  {
    name: "receipts_ledger_status",
    description:
      "Inspect the cryptographic hash-chain integrity and recent command receipts in .receipts/ledger.jsonl.",
    inputSchema: {
      type: "object",
      properties: {
        cwd: { type: "string" },
      },
    },
  },
  {
    name: "receipts_audit_pr",
    description:
      "Fetch and audit any public GitHub Pull Request URL or owner/repo#123 shorthand without cloning.",
    inputSchema: {
      type: "object",
      properties: {
        pr: {
          type: "string",
          description: "GitHub PR URL (https://github.com/owner/repo/pull/123) or owner/repo#123.",
        },
        format: {
          type: "string",
          enum: ["terminal", "markdown", "svg", "sarif", "json"],
        },
        cwd: { type: "string" },
      },
      required: ["pr"],
    },
  },
];

function sendMessage(msg: Record<string, unknown>, framing: "jsonl" | "lsp"): void {
  const body = JSON.stringify(msg);
  if (framing === "lsp") {
    const len = Buffer.byteLength(body, "utf8");
    process.stdout.write(`Content-Length: ${len}\r\n\r\n${body}`);
  } else {
    process.stdout.write(`${body}\n`);
  }
}

async function handleToolCall(
  defaultCwd: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
  const cwd = typeof args.cwd === "string" && args.cwd ? args.cwd : defaultCwd;

  switch (name) {
    case "receipts_run_verified": {
      const command = typeof args.command === "string" ? args.command.trim() : "";
      if (!command) {
        return {
          isError: true,
          content: [{ type: "text", text: "Missing required argument: command" }],
        };
      }
      const res = recordCommand(cwd, [command], { quiet: true });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                seq: res.entry.seq,
                command: res.entry.command,
                category: res.entry.category,
                exitCode: res.exitCode,
                durationMs: res.entry.durationMs,
                stdoutHash: res.entry.stdoutHash,
                entryHash: res.entry.entryHash,
                stdoutTail: res.stdout.slice(-1500),
                stderrTail: res.stderr.slice(-1000),
              },
              null,
              2,
            ),
          },
        ],
      };
    }

    case "receipts_audit_diff": {
      const staged = Boolean(args.staged);
      const range = typeof args.range === "string" ? args.range : undefined;
      const claimText = typeof args.claimText === "string" ? args.claimText : undefined;

      const meta = getRepoMetadata(cwd);
      const { scope, diffText } = getGitDiff(cwd, { staged, range });
      const ledger = readLedger(cwd);
      const config = loadConfig(cwd);
      const existingFiles = collectExistingFiles(cwd, diffText, claimText);

      const report = audit({
        diffText,
        claimText,
        ledger,
        existingFiles,
        repoName: meta.repoName,
        branch: meta.branch,
        commitSha: meta.commitSha,
        scope,
        config,
      });

      return {
        content: [
          {
            type: "text",
            text: `${renderTerminalReceipt(report, { color: false })}\n\n${JSON.stringify(report, null, 2)}`,
          },
        ],
      };
    }

    case "receipts_verify_claims": {
      const claimText = typeof args.claimText === "string" ? args.claimText : "";
      const meta = getRepoMetadata(cwd);
      const diffData =
        typeof args.diffText === "string"
          ? { scope: "provided-diff", diffText: args.diffText }
          : getGitDiff(cwd);
      const ledger = readLedger(cwd);
      const config = loadConfig(cwd);
      const existingFiles = collectExistingFiles(cwd, diffData.diffText, claimText);

      const report = audit({
        diffText: diffData.diffText,
        claimText,
        ledger,
        existingFiles,
        repoName: meta.repoName,
        branch: meta.branch,
        commitSha: meta.commitSha,
        scope: diffData.scope,
        config,
      });

      return {
        content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
      };
    }

    case "receipts_generate": {
      const format = typeof args.format === "string" ? args.format : "markdown";
      const staged = Boolean(args.staged);
      const claimText = typeof args.claimText === "string" ? args.claimText : undefined;

      const meta = getRepoMetadata(cwd);
      const { scope, diffText } = getGitDiff(cwd, { staged });
      const ledger = readLedger(cwd);
      const config = loadConfig(cwd);
      const existingFiles = collectExistingFiles(cwd, diffText, claimText);

      const report = audit({
        diffText,
        claimText,
        ledger,
        existingFiles,
        repoName: meta.repoName,
        branch: meta.branch,
        commitSha: meta.commitSha,
        scope,
        config,
      });

      let output: string;
      switch (format) {
        case "svg":
          output = renderThermalReceiptSvg(report);
          break;
        case "markdown":
          output = renderMarkdownReceipt(report);
          break;
        case "sarif":
          output = renderSarif(report);
          break;
        case "json":
          output = JSON.stringify(report, null, 2);
          break;
        case "terminal":
        default:
          output = renderTerminalReceipt(report, { color: false });
          break;
      }

      return { content: [{ type: "text", text: output }] };
    }

    case "receipts_ledger_status": {
      const entries = readLedger(cwd);
      const verification = verifyLedgerFile(cwd);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ verification, entries }, null, 2),
          },
        ],
      };
    }

    case "receipts_audit_pr": {
      const pr = typeof args.pr === "string" ? args.pr.trim() : "";
      if (!pr) {
        return {
          isError: true,
          content: [{ type: "text", text: "Missing required argument: pr" }],
        };
      }
      const format = typeof args.format === "string" ? args.format : "terminal";
      const { report } = await fetchAndAuditGitHubPr(pr, { cwd });
      let text: string;
      if (format === "svg") text = renderThermalReceiptSvg(report);
      else if (format === "markdown") text = renderMarkdownReceipt(report);
      else if (format === "sarif") text = renderSarif(report);
      else if (format === "json") text = JSON.stringify(report, null, 2);
      else text = `${renderTerminalReceipt(report, { color: false })}\n\n${JSON.stringify(report, null, 2)}`;
      return { content: [{ type: "text", text }] };
    }

    default:
      return {
        isError: true,
        content: [{ type: "text", text: `Unknown tool: ${name}` }],
      };
  }
}

export function startMcpServer(defaultCwd: string): void {
  let buffer = "";
  let detectedFraming: "jsonl" | "lsp" = "jsonl";

  const dispatch = async (req: JsonRpcRequest, framing: "jsonl" | "lsp") => {
    const hasId = req.id !== undefined && req.id !== null;
    if (req.method === "notifications/initialized" || req.method === "initialized") {
      return;
    }

    try {
      if (req.method === "initialize") {
        const protocolVersion =
          typeof req.params?.protocolVersion === "string"
            ? req.params.protocolVersion
            : "2024-11-05";
        if (hasId) {
          sendMessage(
            {
              jsonrpc: "2.0",
              id: req.id,
              result: {
                protocolVersion,
                capabilities: { tools: {} },
                serverInfo: { name: "show-me-the-receipts", version: "2.1.0" },
              },
            },
            framing,
          );
        }
        return;
      }

      if (req.method === "ping") {
        if (hasId) sendMessage({ jsonrpc: "2.0", id: req.id, result: {} }, framing);
        return;
      }

      if (req.method === "tools/list") {
        if (hasId) {
          sendMessage({ jsonrpc: "2.0", id: req.id, result: { tools: MCP_TOOLS } }, framing);
        }
        return;
      }

      if (req.method === "tools/call") {
        const toolName = String(req.params?.name ?? "");
        const toolArgs =
          typeof req.params?.arguments === "object" && req.params.arguments !== null
            ? (req.params.arguments as Record<string, unknown>)
            : {};
        const result = await handleToolCall(defaultCwd, toolName, toolArgs);
        if (hasId) {
          sendMessage({ jsonrpc: "2.0", id: req.id, result }, framing);
        }
        return;
      }

      if (hasId) {
        sendMessage(
          {
            jsonrpc: "2.0",
            id: req.id,
            error: { code: -32601, message: `Method not found: ${req.method}` },
          },
          framing,
        );
      }
    } catch (err) {
      if (hasId) {
        sendMessage(
          {
            jsonrpc: "2.0",
            id: req.id,
            error: {
              code: -32603,
              message: err instanceof Error ? err.message : "Internal MCP server error",
            },
          },
          framing,
        );
      }
    }
  };

  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    buffer += chunk;

    while (buffer.length > 0) {
      if (buffer.startsWith("Content-Length:")) {
        detectedFraming = "lsp";
        const headerEnd = buffer.indexOf("\r\n\r\n");
        if (headerEnd === -1) break;
        const header = buffer.slice(0, headerEnd);
        const match = header.match(/Content-Length:\s*(\d+)/i);
        if (!match || !match[1]) {
          buffer = buffer.slice(headerEnd + 4);
          continue;
        }
        const len = Number(match[1]);
        const rest = buffer.slice(headerEnd + 4);
        const byteBuf = Buffer.from(rest, "utf8");
        if (byteBuf.length < len) break;
        const msgStr = byteBuf.subarray(0, len).toString("utf8");
        buffer = byteBuf.subarray(len).toString("utf8");
        try {
          const parsed = JSON.parse(msgStr) as JsonRpcRequest;
          dispatch(parsed, "lsp");
        } catch {
          // ignore invalid frame
        }
      } else {
        const nl = buffer.indexOf("\n");
        if (nl === -1) break;
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        try {
          const parsed = JSON.parse(line) as JsonRpcRequest;
          dispatch(parsed, detectedFraming);
        } catch {
          // ignore malformed line
        }
      }
    }
  });
}
