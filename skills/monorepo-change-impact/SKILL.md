---
name: monorepo-change-impact
description: 修改既有公开包导出/符号、组件属性或事件、框架类型适配、package.json 发布字段、跨 workspace 运行时契约，或评审 breaking change / changeset semver 定级时调用；单包内部重构或无下游消费者的独立私有包新建跳过。
---

# Monorepo Change Impact

仅当改动影响既有公开包契约或跨 workspace 可观察行为时执行；单包纯内部重构，或尚无其他 workspace 消费的新建独立私有包（`private: true`）跳过。

## 内置查询脚本（权威来源）

在仓库根运行（自包含，仅依赖 Node 内置模块；稀疏态自动从 Git 索引补读隐藏 manifest）：

```sh
node .agents/skills/monorepo-change-impact/repo-query.mjs verify [--json] [--base <git-ref> | --staged | --worktree] <changed-path>...
node .agents/skills/monorepo-change-impact/repo-query.mjs contract [--json] <scoped-package-name>
node .agents/skills/monorepo-change-impact/repo-query.mjs contract-diff [--json] --base <git-ref>
```

- **信任与收口边界**：`repo-query.mjs` 输出与本技能规则即权威依据。**不要**手工遍历 `packages/*/package.json` 或 `apps/*/package.json` 重建依赖图，也**不要**翻读 `repo-query.mjs` 源码、`docs/agents/*`、`scripts/checks/*`、`turbo.json`、`vite.config.ts` 或 `git log` 去二次印证本技能已给出的规则。
- **预注入摘要复用**：若载荷已预注入可信 `repo-query.mjs` 摘要（如 PR 自动审查），直接复用，不重复运行脚本。

## 执行步骤（只读核查通常 3–5 条命令即可收口）

### 1. 锁定影响面（先跑脚本）

1. 第一条命令直接运行 `verify --json <changed-path>...`，获取 `directWorkspaces`、`affectedWorkspaces`（完整传递闭包）、`risk` 与 `verification`。
2. 对 `directWorkspaces` 中涉及的已发布包，原样传入其完整包名（如 `@greypan/web-ui`）运行 `contract --json <scoped-package-name>`，获取当前 `version`（`preMajor`）、`exports`/`peerDependencies`/`sideEffects` 及 `directConsumers`/`transitiveConsumers`。

**完成判据**：已取得直接与传递受影响 workspace、风险标记及目标包当前主版本（`0.x` 或 `>=1.0.0`）。

### 2. 核对调用点、同步面与 Semver

- **调用点检索（1–2 条命令收口）**：对受影响的公开符号、导出子路径、组件属性或自定义事件，用 `git grep -n <pattern> HEAD -- ':!pnpm-lock.yaml' ':!**/CHANGELOG.md' ':!**/generated/**'` 一次检索全仓调用点（稀疏工作区下磁盘 grep 会漏掉 skip-worktree 隐藏的 `apps/*`），核实直接与传递消费者命中情况。若改动未指定具体符号（如组件公开属性/事件重构），按组件标签或入口路径跑一次 `git grep -l` 列出命中文件即可；同一目标最多补查 1 次，**不要**反复换路径切分重搜，也**不要**逐个打开组件全文、文档正文、类型定义、消费方源码或 `generated/` 产物。
- **非代码同步面**：列出受影响的框架类型适配、`__tests__/type-fixtures/`、框架 demo，以及手工维护的组件/包文档（如 `docs/*.md`、`docs/*.CN.md`、`README.md`、`README.CN.md`）。
- **Semver 与 Changeset 判定**：
  - 仅在存在真实 git diff 时运行 `contract-diff --json --base <git-ref>` 识别 manifest 级变更；**`contract-diff` 为空仅表示 manifest 未变，绝不等于无 breaking change**，须结合源码改动单独判定公开符号/属性/事件/签名兼容性。
  - 命中 `deterministicBreaking` 或源码级不兼容变更时，按目标包当前 `version` 定级：**`>=1.0.0` 标 `major`；`0.x` 测试版禁止自动升 `major` 到 `1.0.0`（除非用户显式授权 GA），统一标 `minor` 并在 changeset 正文开头标注 `BREAKING:`**。
  - 命中 `heuristicReview`（导出目标路径、`files`/`peerDependencies`/`sideEffects` 变更）时逐项核实兼容性，并在 changeset 中写明 bump 理由。

**完成判据**：每个变更的公开符号/子路径均有 `git grep ... HEAD` 证据（或确认 0 命中），每个受影响已发布包均有明确 semver 定级与版本依据。

### 3. 验证层级与立即收口

- 按 `verify` 输出的 `verification.required` 执行或列出验证命令：公开包契约变更须在**仓库根**执行 `pnpm run build`、`pnpm run check-pack`、`pnpm run test`（均为根级脚本，**勿**写成 `pnpm --filter <pkg> run check-pack`）。
- 当 `browserRuntime=true` 时，必须以 `*.browser.spec.ts` 与真实浏览器（`agent-browser`）作为集成验证证据（jsdom 与 build 仅作前置检查）。
- **立即交付（硬收口）**：一旦齐备以下四项，**立即停止继续读文件或跑命令**，直接输出结构化结论——① 实际影响面（直接 + 传递消费者与风险）；② 兼容结论与 Semver/Changeset 定级（含 `0.x`/`>=1.0.0` 依据）；③ 同步清单与须执行/已执行的验证命令；④ 未覆盖缺口（如外部 npm 消费者、未实跑的浏览器或构建项）。
