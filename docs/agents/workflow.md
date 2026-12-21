# 开发工作流、提交与授权边界

本文件规定从方案到合并的流程、授权边界、PR 自动跟进闭环与 Git 提交规范。PR review 判据见 [`review.md`](./review.md)，发布与 Changeset 见 [`release.md`](./release.md)。

## 从方案到合并

流程顺序：方案 → 独立 worktree 实施与测试 → 前端改动过[`前端冒烟门`](./verification.md#前端冒烟门) → 推送前变基到最新 `origin/main` 并过[`推送前本地门禁`](./verification.md#推送前本地门禁由-vite-hookspre-push-自动执行) → 提交并推送 / 创建 PR → **自动跟进 CI workflow 与 PR review 闭环** → 全部证据覆盖当前 base/head 且无未决 `Block` 后，经用户授权合并。

## 授权边界与 PR 自动跟进

### 自主执行（预授权，无需逐次请示）

- 独立任务 worktree 内的只读调查、以及非破坏性本地构建、测试、lint、类型检查与源码修复闭环。
- 清理系统临时目录内容，以及回收归属已确认由本任务启动的浏览器进程与本地 dev server。
- **PR 自动跟进闭环**：PR 创建后可自主持续跟进 CI 与 `PR review`、常规追加修复（不触及下方需授权高风险边界）或回复误判依据，执行纪律与三轮封顶见 [`review.md`](./review.md#发现分档与-pr-自动跟进闭环)。

### 需逐次用户明确授权

以下外部或不可逆高风险操作执行前必须取得用户明确同意（说明操作内容、影响范围与风险，等待用户确认；无回复不等于同意）：

- 首次创建 PR、手动合并 PR（合并前须核对 `PR review reported` 与 `PR review clearance` 状态及最新审查结论，用 `--squash --match-head-commit <HEAD>`，不用 `--admin` 或无条件 `--auto`）、修改 PR 标题/base 等元数据（预授权例外的 `pr-auto-update-queue` 自动合并资格与撤销规则见 [`review.md`](./review.md#合并前核对)；需人工验收的 PR 须以 Draft 创建或事前加 `no-auto-merge` 标签，已开启后即时刹车转回 Draft 或手动点击 `Disable auto-merge`）。
- **发表 `/pr-review-ack` 或 `/pr-review-override` 放行指令**（严禁在 PR 自动跟进闭环中擅自代发，放行条件与 4 档效力见 [`review.md`](./review.md#合并前核对)）。
- 改写已推送分支历史（`force-push` / `rebase` 已推分支）、删除远端分支或变更 tag（PR 自动跟进闭环内的常规追加推送除外）。
- 发布或对外交付（npm / Wails release / 后端容器发布与部署）。
- 变更依赖与供应链配置（`package.json` 依赖、`pnpm-workspace.yaml` 策略、`.npmrc`、`.mise.toml`）或 CI workflow 定义。
- 读写凭证/密钥、修改共享客户端权限配置，或不可逆删除非临时数据。
- 调大任何 timeout、等待上限或重试上限（须先查明根因并附实测耗时证据）。

## 工具接入纪律

- **MCP 评估原则**：优先采用 CLI + Skill（沿用 `gh`、`ctx7`、`agent-browser`、[`repo-query.mjs`](../../skills/monorepo-change-impact/repo-query.mjs) 模式）；确需新增 MCP 时，逐项评估其固定 Schema 上下文开销与高频不可替代价值后再接入。

## Git 提交与 Hooks

- **scope 规则**：`commitlint` 类型/字数/语言规则以 [`commitlint.config.js`](../../commitlint.config.js) 为准。scope 标识受影响 workspace（跨包用逗号分隔）；嵌套 workspace 归最近祖先（如 `apps/interweave/frontend` 用 `interweave`）；根非包改动（`scripts/`、根配置、CI、指令文档）用 `root`。
- **提交脚本**：先暂存预期文件并用 `git diff --staged` 核对，再用脚本预览并提交（不绕开脚本用 `git commit -F`）：
  ```bash
  bash scripts/workflow/commit.sh <type> <scope> "<subject>" --dry
  ```
- **推送前变基 `origin/main`**：
  - **首次推送新分支前**：提交完成后执行 `git fetch origin main && git rebase origin/main`，推送时由 `.vite-hooks/pre-push` 自动执行[`推送前本地门禁`](./verification.md#推送前本地门禁由-vite-hookspre-push-自动执行)（含只读基线新鲜度守卫兜底，落后于远端 `main` 时 fail-fast 阻断），保证基线最新、提交线性且验证覆盖最终待推树。
  - **已推送分支再推送（含 PR 自动跟进闭环）**：在既有 PR 上仅追加提交时常规追加推送；若因 `origin/main` 前进需要变基，按上方「需逐次用户明确授权」取得用户同意后执行 `git fetch origin main && git rebase origin/main`，通过 `pre-push` 门禁后再使用 `--force-with-lease` 推送。
- **署名**：由 agent 创建的 commit 使用实际执行体的官方名称与邮箱（用户显式指定时优先）；不捏造邮箱、不冒用其他 agent、不改写 Git 配置。`Co-authored-by` 只记录实际参与的 agent。
- **Hooks 与 fixer**：pre-commit 先执行 `vp staged --no-concurrent`（按根 `vite.config.ts` 的 `staged` 配置对暂存文件自动修复格式化/lint 并阻断 `cspell` 拼写错误），再执行 `check-pre-commit`（仓级策略校验，会先构建 `@greypan/monorepo-kit` 产物）；`fix-code` 可能改写多文件但**不会自动暂存**，运行后核对 diff 再只暂存预期文件。**严禁**使用 `--no-verify`、`--no-gpg-sign`、`HUSKY=0`、`VP_GIT_HOOKS=0`、`VITE_GIT_HOOKS=0` 绕过检查，且**严禁 Agent 擅自启用 `PRE_PUSH_ALLOW_STALE_BASE=1`**（仅限用户显式授权的 stacked PR / hotfix / backport 等合法非 `main` 基线分支）。
