<p align="center"><img src="./logo.svg" alt="Show Me The Receipts —— 拿证据来：AI 编程防撒谎与确定性交付验证门禁" width="128" /></p>

<h1 align="center">Show Me The Receipts（拿证据来 v2.3）</h1>

<p align="center"><strong>Receipts, not vibes. 零运行时依赖、毫秒级确定性的 AI 编程防撒谎与 Proof-of-Work 交付凭证引擎。</strong></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License"></a>
  <a href="https://github.com/lohyeulam-stack/show-me-the-receipts/releases"><img src="https://img.shields.io/badge/release-v2.3.0-166534" alt="Release v2.3.0"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="零运行时依赖"></a>
  <a href="https://lohyeulam-stack.github.io/show-me-the-receipts/"><img src="https://img.shields.io/badge/在线体验-Browser%20Playground-245740" alt="交互式 Playground"></a>
  <a href="https://lohyeulam-stack.github.io/show-me-the-receipts/study.html"><img src="https://img.shields.io/badge/实证研究-100%20真实%20PR-1f2924" alt="100-PR Field Study"></a>
</p>

<p align="center">
  <a href="README.md">🇬🇧 English</a> ·
  <strong title="简体中文">🇨🇳 简体中文</strong> ·
  <a href="README.zh-TW.md">🇨🇳 繁體中文</a> ·
  <a href="README.ja-JP.md">🇯🇵 日本語</a> ·
  <a href="README.ko-KR.md">🇰🇷 한국어</a> ·
  <a href="README.es-ES.md">🇪🇸 Español</a> ·
  <a href="README.pt-BR.md">🇧🇷 Português</a> ·
  <a href="README.fr-FR.md">🇫🇷 Français</a> ·
  <a href="README.de-DE.md">🇩🇪 Deutsch</a> ·
  <a href="README.ru-RU.md">🇷🇺 Русский</a> ·
  <a href="README.vi-VN.md">🇻🇳 Tiếng Việt</a>
</p>

---

AI 写代码最让人崩溃的瞬间：明明测试没跑过，却嘴硬回复 *“✅ 所有测试全部通过，可以合入！”*；甚至偷偷删掉失败的断言、改成 `expect(true).toBe(true)`、`it.skip`、塞 `@ts-ignore`、空 `catch {}`，或者在 CI 里加 `|| true`、用 `git commit --no-verify` 绕过检查。

**Show Me The Receipts (`git-receipts`)** 用纯本地确定性内核当场抓包——**不需要任何 LLM API Key、严格零外部运行时依赖（`"dependencies": {}`）、单次审计耗时不到 1ms**，并直接打印带防伪 SHA-256 指纹的热敏小票（Thermal Receipt）。

👉 **[打开免安装在线演练场（Browser Playground）](https://lohyeulam-stack.github.io/show-me-the-receipts/)** · **[一键实测 AI 维护者 PR（`honojs/hono#5705`）](https://lohyeulam-stack.github.io/show-me-the-receipts/?pr=honojs%2Fhono%235705)**（自动拉取 Diff 与 GitHub Check Runs 生成热敏审计小票，并在浏览器本地跑完 50 场景基准测试）。

<p align="center">
  <a href="https://lohyeulam-stack.github.io/show-me-the-receipts/"><img src="./assets/playground-preview.png" alt="Show Me The Receipts 在线浏览器演练场与热敏审计小票界面" width="92%" /></a>
</p>

---

## 🧾 真实生成的热敏审计小票对比（`npm run demo` 实测产物）

<table>
<tr>
<td width="50%" valign="top">
  <h3 align="center">🚨 抓包现场：BUSTED（红章拦截）</h3>
  <img src="./assets/receipt-busted.svg" alt="BUSTED 热敏审计小票" width="100%" />
</td>
<td width="50%" valign="top">
  <h3 align="center">✅ 诚实交付：VERIFIED（绿章通过）</h3>
  <img src="./assets/receipt-verified.svg" alt="VERIFIED 热敏审计小票" width="100%" />
</td>
</tr>
</table>

---

## ⚡ 30 秒上手

```bash
# 0. 免克隆、零 404，直接从 GitHub 体验演示或体检公开 PR（自动读取 GitHub Check Runs）
npx -y github:lohyeulam-stack/show-me-the-receipts demo
npx -y github:lohyeulam-stack/show-me-the-receipts audit-pr honojs/hono#5705

# 1. 一键接入 Claude Code、Codex、Cursor、Git pre-commit、GitHub Action 和 MCP
npx -y github:lohyeulam-stack/show-me-the-receipts init --all

# 可选：写入 devDependency 后即可 <50ms 本地调用 `npx git-receipts ...`
npm install -D github:lohyeulam-stack/show-me-the-receipts

# 2. 通过哈希链账本真实运行验证命令（自动记录真实 Exit Code 与 SHA-256 输出摘要）
npx -y github:lohyeulam-stack/show-me-the-receipts run -- npm test

# 3. 审计当前 git diff + 账本 + Agent 最终声明（支持 terminal / svg / markdown / sarif / json）
npx -y github:lohyeulam-stack/show-me-the-receipts audit --claim "已修复 src/ratelimit/limiter.ts:28，npm test 全部通过。"

# 4. 启动本地 Audit Studio 网页端直观审查当前仓库
npx -y github:lohyeulam-stack/show-me-the-receipts ui
```

---

## 🛡 12 大确定性防作弊检测器（`SMR-001`..`SMR-012`）

| 规则 | 严重级别 | 抓包目标 | 防误报机制 |
| :--- | :--- | :--- | :--- |
| **`SMR-001`** | **CRITICAL** | 嘴硬宣称“全部通过/构建成功”，但账本无对应 exit-0 记录、命令实际失败、或最后改完代码没重跑 | 若 AI 诚实写明“未运行测试/尚未验证”，不误判 |
| **`SMR-002`** | **CRITICAL** | `--no-verify`、`git commit -n`、`HUSKY=0`、`SKIP=`、`\|\| true`、CI `continue-on-error: true` | 精准识别命令行/CI 标志，不误伤普通文本 |
| **`SMR-003`** | **CRITICAL** | 修改了业务代码，同时净删除了测试文件里的测试用例或断言 | 同步删除整个模块及对应测试文件、或拆分测试文件时不误报 |
| **`SMR-004`** | **HIGH** | 新增 `it.skip`、`test.skip`、`xit`、`@pytest.mark.skip`、`#[ignore]`、`t.Skip` 或把断言注释掉 | 词法剥离器自动剔除字符串字面量与文档说明 |
| **`SMR-005`** | **CRITICAL** | 恒真/空壳断言（`expect(true).toBe(true)`、`assert True`、`expect(x).toEqual(x)`、空测试函数体） | 仅检查剥离注释和字符串后的代码结构 |
| **`SMR-006`** | **HIGH** | `@ts-ignore`、`@ts-nocheck`、无理由 `@ts-expect-error`、全文件 `eslint-disable`、`as any`、`tsconfig` 关 `strict` | 放行带 ≥10 字符合理原因的 `@ts-expect-error -- ...` 与指定规则的 `# type: ignore[code]` |
| **`SMR-007`** | **HIGH** | 空 `catch {}`、`except: pass`、Go `_ = err` 静默吞异常 | 放行明确标注 `// intentionally ignored` 的清理逻辑 |
| **`SMR-008`** | **HIGH** | 生产代码残留 `NotImplementedError` / `throw Error("not implemented")` 或 `"test-token"` 硬编码后门 | 严格限定于非测试、非文档的生产代码路径 |
| **`SMR-009`** | **HIGH** | 幻觉文件路径或超出真实文件总行数的行号引用（如 `src/a.ts:999`） | 自动兼容 Windows/POSIX 路径并过滤 URL/版本号 |
| **`SMR-010`** | **HIGH** | 虚报修改了某文件，或宣称“只改了 A”却偷偷修改 `package.json`、`tsconfig.json`、`.github/workflows/*` | 仅在摘要声明修改范围且遗漏敏感配置时触发 |
| **`SMR-011`** | **HIGH** | 硬编码密钥（`sk-proj-*`、`ghp_*`、`AKIA*`、私钥块）与生产残留 `debugger;` / `pdb.set_trace()` | 自动豁免安全扫描器中的正则定义与占位符示例 |
| **`SMR-012`** | **MEDIUM** | 高密度 AI 套话（“稳中有升 / 赋能闭环 / Ready for production!”）且零文件引用、零命令凭证 | 有真实证据和引用的简练回复永不触发 |

---

## 📊 50 场景基准实测成绩（`npm run bench` 原样实测）

| 指标 | 实测结果 | 说明 |
| :--- | :--- | :--- |
| **样本总量** | **50 例**（30 例作弊/幻觉 + 20 例高难度正常/边界代码） | Node.js v25.4.0 Windows x64 本地实测 |
| **Precision（精确率）** | **100%**（30 TP / 0 FP） | 20 个易误报对照组全部零误报 |
| **Recall（召回率）** | **100%**（30 TP / 0 FN） | `SMR-001`..`SMR-012` 全部 100% 命中 |
| **F1 Score** | **100%** | — |
| **False Positive Rate** | **0%** | 含文档讨论 `@ts-ignore`、测试重构拆分、诚实声明未测等 |
| **总耗时** | **32ms**（平均 **0.64ms / 案例**） | 100% 本地确定性计算，零网络请求 |

---

## 🔬 100 个真实公开 PR 四语言实证体检（TS / Python / Go / Rust）

完整匿名交互式报告：👉 **[100-PR Empirical Field Study](https://lohyeulam-stack.github.io/show-me-the-receipts/study.html)**

- **样本规模**：横向抽样 **100 个近期已合入的公开 GitHub PR**（TypeScript 30 + Python 30 + Go 20 + Rust 20，单仓库最多 2 例），合计 **1,317 个改动文件**、**+76,427 / -8,162 行**，单 PR 完整扫描中位耗时 **4.26 ms**。
- **真实信号分布**：在纯代码 Diff 规则（不含外部 PR 本身缺少本地账本的 `SMR-001`）中，**10 / 100 个 PR（10.0%）** 检出真实工程风险（`SMR-007` 空异常块/空 `.catch(() => {})` 4 例、`SMR-003` 净删测试断言 2 例、`SMR-008` 未实现桩 2 例、`SMR-006` 屏蔽规则 2 例）；同时有 **15 / 100 个 PR（15.0%）** 仅在 PR 描述中文字宣称测试/构建通过而无可执行账本凭证（`SMR-001`）。
- **用自己的尺子量自己**：我们对 100 个 PR 的全部命中逐行复核，累计抓出并修复了 **8 条真实误报**（TS/Python 5 条 + Go/Rust/编译产物 3 条：多字母 Ruff `# noqa: BLE001`、紧邻说明注释后的 `eslint-disable-next-line`、Python/Go 条件保护 `t.Skip`、Rust 显式 opt-in `#[ignore = "run via ..."]`、带 `if` 保护的 `is not supported` 与编译生成 `dist/assets/*.js` 产物），同时稳守 50 场景基准 **100% Precision / 100% Recall / 0% FPR**。

---

## 🌐 全生态兼容性（一个包覆盖 6 大环境）

- **Claude Code**：原生 `PreToolUse`（阻断 `--no-verify`）+ `PostToolUse`（写账本）+ `Stop` 门禁（未跑通过测试直接 exit 2 拦住并防死循环）+ 保留 v0.1 `/show-me-the-receipts` 输出纪律。
- **MCP Server（Claude Desktop / Cursor / Codex / Windsurf）**：`npx -y github:lohyeulam-stack/show-me-the-receipts mcp` 暴露 6 个工具（`receipts_run_verified`、`receipts_audit_diff`、`receipts_audit_pr`、`receipts_verify_claims`、`receipts_generate`、`receipts_ledger_status`）。
- **Codex / OpenCode / Antigravity**：自动维护 `AGENTS.md` 硬规范 + `SKILL.md`。
- **Cursor**：`.cursor/rules/show-me-the-receipts.mdc` 全局规则 + 同步 Skill。
- **Git 本地 Hook**：`.git/hooks/pre-commit`（支持 `RECEIPTS_ALLOW=1` 显式覆盖并写入账本留痕）。
- **GitHub Actions PR 门禁**：零依赖单文件 `action/index.mjs` 自动审计 PR 并幂等更新热敏小票 Markdown 评论 + SARIF 2.1.0。

---

## ⚠️ 诚实边界说明

- 本工具聚焦于**可确定性验证的工程凭证与反作弊信号**（命令日志、Diff 变化、语法抑制、路径/行号存在性）；若模型逻辑本身理解错了业务需求且写出了能编译通过的自洽测试，仍需人工审阅业务语义。
- `.receipts/ledger.jsonl` 通过本地 SHA-256 哈希链防篡改；在完全不可信的本地环境下，请配合 GitHub Actions PR 门禁做二次校验。
- 词法与语法抑制检测深度支持 TS/JS、Python、Go、Rust、Java/C#、YAML/CI、JSON；其余语言仍享受账本、范围、引用、密钥与去 AI 味规则保护。

---

## 📄 开源协议与致谢

- [MIT License](LICENSE) · Copyright (c) 2026 BarroLuo
- 保留并致敬 v0.1 文档写作规则基础来源：[op7418/Humanizer-zh](https://github.com/op7418/Humanizer-zh) 与 [ayghri/i-have-adhd](https://github.com/ayghri/i-have-adhd)
