---
name: apps-sparse-checkout
description: 在独立任务 worktree 中按 apps/<dir-name> 收缩、切换、校验或恢复 git sparse checkout（仅隔离其他 apps/*，packages/ 与根级目录始终全量保留）。
disable-model-invocation: true
---

# Apps Sparse Checkout

仅在**独立任务 worktree**（严禁在共享主 worktree 执行，脚本会对主 worktree 的 `--app` 写操作默认拒绝）且用户显式要求将改动收敛到指定 `apps/<dir-name>` 时使用；`packages/` 与全部根级目录始终全量保留，常规开发默认全树（见 `docs/agents/environment.md`）。

## 运行入口

在目标任务 worktree 根目录统一通过 `mise exec --` 调用（完整参数见 `--help`；若仓库未建立 `.agents/skills` 软链，改用 `skills/apps-sparse-checkout/sparse-checkout.mjs`）：

```sh
mise exec -- node .agents/skills/apps-sparse-checkout/sparse-checkout.mjs --app <dir-name>... [--allow-dirty] [--dry-run] [--json]
mise exec -- node .agents/skills/apps-sparse-checkout/sparse-checkout.mjs --app <dir-name>... --check [--json]
mise exec -- node .agents/skills/apps-sparse-checkout/sparse-checkout.mjs --status [--json]
mise exec -- node .agents/skills/apps-sparse-checkout/sparse-checkout.mjs --restore [--json]
```

`<dir-name>` 取 `apps/` 下直接子目录名（如 `interweave`）。

## 操作路径与完成判据

### 1. 收缩或幂等切换（`--app <dir-name>...`）

1. **前置核查**：确认当前处于独立任务 worktree。若工作区存在未提交改动（含稀疏态切换目标时旧目标 `apps/*` 的未提交改动）或需预览范围，先运行 `--app <dir-name>... --dry-run`。脚本在检测到 cone 外存在未提交改动时默认拒绝执行；一旦发现 cone 外脏路径，**立即停止收缩并向用户列出脏路径等待处置，不得擅自提交、暂存、丢弃或自行加 `--allow-dirty`**（仅在用户明确授权后方可加 `--allow-dirty` 放行；若未提交改动全部位于新目标 cone 内，可直接执行）。
2. **执行与判据**：干净任务 worktree 直接运行 `--app <dir-name>...`（稀疏态可直接重跑 `--app` 幂等切换）。**完成判据**：退出码 `0`、目标应用可见且依赖已同步。若输出提示依赖跳过，在 `mise exec --` 环境下重跑同一 `--app` 命令补齐同步；若执行失败（脚本自动回滚至进入前状态），运行 `--status` 确认回滚落地，若仍呈异常态则停止后续操作并向用户汇报原始状态。

### 2. 只读诊断与漂移校验（`--status` / `--check`）

运行 `--status` 查看当前模式、可见/隐藏应用与告警（`non-cone` 模式下 `dirtyOutsideCone` 不按 cone 规则评估），或运行 `--app <dir-name>... --check` 校验当前 cone 是否漂移。发现 `non-cone` 模式或 `packages/` 被隐藏时，通过 `--app <dir-name>...` 或 `--restore` 修复。

### 3. 恢复全树（`--restore`）

- **何时必须先恢复**：稀疏树仅用于目标应用改动与 `check-pre-commit`。进入以下任一任务前必须先执行 `--restore`：
  1. 全仓门禁（`test-scripts`、`check-context`、`check-policy`、`check-pre-push` / `git push`，见 `docs/agents/verification.md`）或无 `--filter` 的根级构建与测试；
  2. 依赖/lockfile 变更、非 `--frozen-lockfile` 的 `pnpm install` 或根共享配置变更；
  3. 改写分支、历史或跨 cone 工作区的 Git 操作（如 `merge`、`rebase`、`pull`、`cherry-pick`、`revert`、`reset`、`stash`、切分支）；
  4. 改动涉及 `packages/*` 或新增、删除、重命名 `apps/*`。
- **非回滚与 no-op 陷阱（完成判据）**：`--restore` 解除稀疏后若 `pnpm install --frozen-lockfile` 失败或被跳过，worktree **已处于全树状态且不会回滚**；此时重跑 `--restore` 会 no-op 退出 `0` 且不安装依赖，绝不可仅凭退出码 `0` 判完成。必须核实本次输出已实际完成依赖同步，否则直接补跑 `mise exec -- pnpm install --frozen-lockfile`（后续跑全仓门禁或需构建产物时再跑 `mise exec -- pnpm run build`），并向用户汇报全部告警。

## 稀疏树检索规则

`rg`/Glob 仅覆盖已检出文件：跨隐藏 `apps/*` 全局搜索用 `git grep <pattern> HEAD`（暂存区用 `--cached`），读取隐藏文件用 `git show HEAD:<path>`；若当前可见文件存在未暂存改动，须叠加工作区检索（`rg` 或无 ref 的 `git grep`）以免漏检。
