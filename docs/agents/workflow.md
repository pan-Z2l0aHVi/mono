# 开发工作流、提交与授权边界

PR 审查判据见 [`review.md`](./review.md)，发布与 Changeset 见 [`release.md`](./release.md)。

## 从方案到合并

方案 → 独立 worktree 实施与测试 → 前端改动过[`前端冒烟门`](./verification.md#前端冒烟门) → 变基到最新 `origin/main` 并过[`推送前本地门禁`](./verification.md#推送前本地门禁由-vite-hookspre-push-自动执行) → 提交并推送 / 创建 PR → **自动跟进 CI 与 PR review 闭环** → 证据覆盖当前 base/head 且无未决 `Block` 后，经用户授权合并。

## 授权边界与 PR 自动跟进

### 自主执行（预授权）

- 独立 worktree 内的只读调查、非破坏性本地构建、测试、lint、类型检查与源码修复闭环。
- 清理系统临时目录，回收确认由本任务启动的浏览器进程与本地 dev server。
- **PR 自动跟进闭环**：PR 创建后自主跟进 CI 与 `PR review`、常规追加修复（不触及下方需授权边界）或回复误判依据（执行纪律与三轮封顶见 [`review.md`](./review.md#发现分档与-pr-自动跟进闭环)）。

### 需逐次用户明确授权

以下外部或不可逆高风险操作前须说明内容、影响与风险并等待用户明确同意（无回复 ≠ 同意）：

- 首次创建 PR、手动合并 PR（核对 `PR review reported`/`PR review clearance` 与最新结论，用 `--squash --match-head-commit <HEAD>`，禁用 `--admin` 或无条件 `--auto`；自动合并例外与撤销见 [`review.md`](./review.md#合并前核对)；需人工验收用 Draft 或 `no-auto-merge` 标签）、修改 PR 标题/base 等元数据。
- **发表 `/pr-review-ack` 或 `/pr-review-override` 放行指令**（严禁 Agent 代发，效力见 [`review.md`](./review.md#合并前核对)）。
- 改写已推送分支历史（`force-push` / `rebase` 已推分支）、删远端分支或变更 tag（PR 自动跟进内的常规追加推送除外）。
- 发布或对外交付（npm / Wails release / 后端容器发布部署）。
- 变更依赖与供应链配置（`package.json` 依赖、`pnpm-workspace.yaml` 策略、`.npmrc`、`.mise.toml`）或 CI workflow。
- 读写凭证/密钥、修改共享客户端权限配置、不可逆删除非临时数据。
- 调大任何 timeout、等待上限或重试上限（须先查根因并附实测耗时证据）。

## 工具接入纪律

- 优先采用 CLI + Skill（如 `gh`、`ctx7`、`agent-browser`、[`repo-query.mjs`](../../skills/monorepo-change-impact/repo-query.mjs)）；仅在具备高频不可替代价值且评估固定 Schema 开销后才新增 MCP。

## Git 提交与 Hooks

- **scope**：规则以 [`commitlint.config.js`](../../commitlint.config.js) 为准。scope 标受影响 workspace（跨包逗号分隔）；嵌套 workspace 归最近祖先（如 `apps/interweave/frontend` 用 `interweave`）；根非包改动用 `root`。
- **提交脚本**：暂存后用 `git diff --staged` 核对，经脚本预览并提交（勿用 `git commit -F` 绕开）：
  ```bash
  bash scripts/workflow/commit.sh <type> <scope> "<subject>" --dry
  ```
- **变基与推送**：首次推送新分支前执行 `git fetch origin main && git rebase origin/main`，推送触发 `.vite-hooks/pre-push` [`推送前本地门禁`](./verification.md#推送前本地门禁由-vite-hookspre-push-自动执行)；已推送分支追加提交直接常规推送，如需变基先取用户授权再 `--force-with-lease`。
- **署名与 Hooks**：commit 署名使用实际执行体官方名与邮箱（用户显式指定优先），不改写 Git 配置；`fix-code` 不会自动暂存，运行后核对 diff 再暂存。**严禁** `--no-verify`、`--no-gpg-sign`、`HUSKY=0`、`VP_GIT_HOOKS=0`、`VITE_GIT_HOOKS=0` 或擅自启用 `PRE_PUSH_ALLOW_STALE_BASE=1`。
