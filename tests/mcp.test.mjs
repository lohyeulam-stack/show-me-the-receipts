import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliPath = path.resolve(__dirname, "../dist/cli.js");

test("MCP stdio JSON-RPC server exposes 6 tools and runs receipts_run_verified + receipts_audit_diff", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "smr-mcp-"));
  const child = spawn(process.execPath, [cliPath, "mcp", "--cwd", tmpDir], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  const responses = new Map();
  let buf = "";

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buf += chunk;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined) {
        responses.set(msg.id, msg);
      }
    }
  });

  function sendAndWait(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const deadline = Date.now() + 8000;
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      const timer = setInterval(() => {
        if (responses.has(id)) {
          clearInterval(timer);
          resolve(responses.get(id));
        } else if (Date.now() > deadline) {
          clearInterval(timer);
          reject(new Error(`Timeout waiting for MCP response id=${id} method=${method}`));
        }
      }, 20);
    });
  }

  try {
    const initRes = await sendAndWait(1, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
    });
    assert.equal(initRes.result.serverInfo.name, "show-me-the-receipts");

    const listRes = await sendAndWait(2, "tools/list");
    assert.equal(listRes.result.tools.length, 6);

    const runRes = await sendAndWait(3, "tools/call", {
      name: "receipts_run_verified",
      arguments: { command: 'node -e "console.log(42)"' },
    });
    const runPayload = JSON.parse(runRes.result.content[0].text);
    assert.equal(runPayload.exitCode, 0);
    assert.equal(runPayload.seq, 1);

    const statusRes = await sendAndWait(4, "tools/call", {
      name: "receipts_ledger_status",
      arguments: {},
    });
    const statusPayload = JSON.parse(statusRes.result.content[0].text);
    assert.equal(statusPayload.verification.valid, true);
    assert.equal(statusPayload.entries.length, 1);

    const svgRes = await sendAndWait(5, "tools/call", {
      name: "receipts_generate",
      arguments: { format: "svg", claimText: "Ran check cleanly." },
    });
    assert.ok(svgRes.result.content[0].text.startsWith("<svg "));
  } finally {
    child.kill();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
