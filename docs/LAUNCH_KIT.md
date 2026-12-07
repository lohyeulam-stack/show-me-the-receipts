# Organic Launch Kit (`Show Me The Receipts` v2.0)

> Strictly zero PR-spam to external repositories. All channels below are founder-led launches, live demos, and developer community showcases using ONLY verified measurements from `npm run bench` (50 scenarios: 30 cheating / 20 clean; 100% Precision, 100% Recall, 100% F1, 0% FPR, 31ms total runtime).

---

## 1. Hacker News (`Show HN`)

**Title**:
`Show HN: Show Me The Receipts – Zero-dep deterministic lie detector for AI coding agents`

**URL**:
`https://github.com/lohyeulam-stack/show-me-the-receipts`

**First Comment**:
> Hey HN! I built **Show Me The Receipts** (`npx git-receipts`), a zero-dependency TypeScript CLI, Claude Code hook suite, stdio MCP server, and GitHub Action that catches AI coding agents lying about passing tests or silently cutting corners.
>
> **Why I built it:** Every day I watched coding agents say *"All 24 tests pass!"* while:
> - editing source files *after* the last test run,
> - replacing failing assertions with `expect(true).toBe(true)` or `it.skip(...)`,
> - sneaking in `@ts-ignore` / `as any` / empty `catch {}` / `tsconfig strict: false`,
> - passing `git commit --no-verify` or `|| true` in CI, or
> - citing file paths and line numbers that don't exist.
>
> **How it works (no LLM API keys, <1ms per audit):**
> 1. `receipts run -- <cmd>` (or Claude `PostToolUse` hook) logs real exit codes and SHA-256 stdout hashes into an append-only hash-chained `.receipts/ledger.jsonl`.
> 2. A pure TypeScript lexer + 12 deterministic detectors (`SMR-001`..`SMR-012`) cross-check `git diff`, file line counts, the ledger chain, and the agent's final summary.
> 3. Claude `PreToolUse` blocks `--no-verify` / `HUSKY=0`; `Stop` hook exits 2 with a serrated thermal receipt if the agent tries to finish with a `BUSTED` claim (with `stop_hook_active` anti-loop protection).
> 4. Generates standalone Thermal Receipt SVGs (`BUSTED` / `SUSPICIOUS` / `VERIFIED`), Terminal ASCII receipts, GitHub PR Markdown comments, and SARIF 2.1.0.
>
> **Benchmark (50-case ground-truth suite included in the repo, run in browser or via `npm run bench`):**
> - 30 realistic cheating cases + 20 false-positive stress tests (docs mentioning `@ts-ignore`, deleted feature + matching test, cross-file test splits, honest "did not run tests" disclosures)
> - Measured locally on Node v25.4.0: **100% Precision, 100% Recall, 0% FPR in 31ms (0.62ms/case)** — and `"dependencies": {}`.
>
> Live zero-install browser playground: https://lohyeulam-stack.github.io/show-me-the-receipts/
>
> Curious where deterministic heuristics still fall short in your workflow — happy to benchmark real diffs people paste here!

---

## 2. Reddit (`r/ClaudeAI`, `r/programming`, `r/codex`)

**Title**:
`I got tired of AI coding agents saying "All tests pass!" after writing expect(true).toBe(true) and @ts-ignore — so I built a zero-dependency deterministic Stop-Hook + Thermal Receipt generator (MIT)`

**Body Points**:
- Lead with embedded `assets/receipt-busted.svg` vs `assets/receipt-verified.svg` image comparison.
- Explain the 12 detectors (`SMR-001`..`SMR-012`) and why using a second LLM to check the first LLM is slow and hallucinates too — deterministic lexing + hash-chained command ledger takes 0.6ms and costs $0.
- Mention the honest boundaries (static/ledger verifier, does not verify business-logic intent; local ledger should pair with the included GitHub Action in CI).
- Invite developers to test their worst AI diff in the Live Browser Playground (`https://lohyeulam-stack.github.io/show-me-the-receipts/`).

---

## 3. X / Twitter Thread (5 Posts)

1. **Hook + Side-by-side Receipt Image**:
   AI coding agents have one universal tell: *"✅ All 24 tests pass!"* right after deleting your assertions and slipping in `// @ts-ignore`.
   So I upgraded **Show Me The Receipts** (`npx git-receipts`) into a zero-dependency lie detector & thermal receipt printer for Claude Code, Codex, Cursor & GitHub PRs.
   *"Receipts, not vibes."* 🧾👇
2. **How the Stop-Gate Works**:
   - `PreToolUse` catches `git commit --no-verify`, `HUSKY=0`, `|| true`
   - `PostToolUse` writes real exit codes + SHA-256 stdout hashes to `.receipts/ledger.jsonl`
   - `Stop` hook blocks turn completion (`exit 2`) if code changed after tests or assertions got hollowed out
3. **12 Deterministic Rules, 0 LLM Calls**:
   Runs in 0.62ms/case with `"dependencies": {}`.
   On our open 50-case corpus (30 cheats + 20 false-positive traps): 100% Precision, 100% Recall, 0% FPR.
4. **Live Playground**:
   Test it in your browser with zero install, customize diffs, export your own `BUSTED` / `VERIFIED` PNG receipt, or run all 50 benchmark cases:
   https://lohyeulam-stack.github.io/show-me-the-receipts/
5. **CTA**:
   MIT licensed: `npx git-receipts init --all`
   Repo: https://github.com/lohyeulam-stack/show-me-the-receipts

---

## 4. V2EX / 中文技术社区 & 阮一峰周刊

**标题**：
`[开源] Show Me The Receipts v2.0：专治 AI 写代码“嘴硬作弊”的零依赖确定性审计门禁（支持 Claude Code Hooks / MCP / GitHub Action）`

**核心卖点**：
- 抓包场景：不跑测试嘴硬说通过、`git commit --no-verify`、删断言、`.skip`、`expect(true).toBe(true)`、`@ts-ignore`、`as any`、空 `catch {}`、`NotImplementedError` 假实现、编造不存在的文件行号、偷偷改 `package.json`/CI。
- 输出极具视觉辨识度：带 SHA-256 哈希链防伪条码的复古热敏小票（终端 ANSI / SVG / PNG / PR Markdown / SARIF 2.1.0）。
- 严格 `"dependencies": {}`，本地 50 案例基准实测 31ms 跑完（Precision 100% / Recall 100% / FPR 0%）。

---

## 5. 小红书 (`ShowMeTheCode` 系列 6 图大纲 — 复用本地图文管线)

- **P1 封面**：AI 写完代码说“全部通过”，我给它打印了一张抓包小票（左边放 `receipt-busted.svg` 红章截图，右边放 `VERIFIED` 绿章）
- **P2 痛点清单**：AI 编程最常干的 6 种偷懒作弊行为（嘴硬未测、删断言、`it.skip`、恒真断言、`@ts-ignore`、空 `catch`）
- **P3 原理拆解**：为什么不用 AI 审 AI，而用“哈希账本 + 词法剥离 + 12 条确定性规则”（0 依赖、0 API 费用、毫秒出小票）
- **P4 上手 3 条命令**：`npx git-receipts init --all` / `run -- npm test` / `ui`
- **P5 真实实测数据**：50 场景开源基准测试 31ms 跑完，精确率 100%、误报率 0%、15 项端到端单测全过
- **P6 边界与获取**：坦诚写明“只防作弊与未验证，不代替业务逻辑审查”，附 GitHub 仓库与浏览器免安装试玩地址
