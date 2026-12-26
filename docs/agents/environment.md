# Worktree、运行环境与依赖边界

## 新 Worktree 准备与稀疏隔离

- **初始化**：新 worktree 依次运行 `mise install`、`mise exec -- pnpm install --frozen-lockfile`、`mise exec -- pnpm run build`（缺上游 `dist` 会触发假 `TS2307`；纯文档改动可省后两步）。
- **稀疏红线**：默认全树；`packages/` 与根目录永不稀疏。仅用户显式启用 [`.agents/skills/apps-sparse-checkout/SKILL.md`](../../.agents/skills/apps-sparse-checkout/SKILL.md)（Agent 不可自主启用），提交推送前须 `--restore`。

## mise exec、缓存与排障

- **何时包 `mise exec --`**：未激活 mise 的 shell 执行依赖 `TURBO_CACHE_DIR` 或被钉工具（node/pnpm/go/wails3）的命令须加 `mise exec --`。例外：`pnpm run agent:env-doctor` 须裸跑以暴露环境问题；纯 Node 内置的 `.agents/hooks/*.mjs` 直调系统 `node`。
- **缓存与排障**：`scripts/lib/{turbo,go}-cache-dir.sh` 由 `.mise.toml` 求值，须永 exit 0 且单行输出；怀疑 `dist` 损坏跑 `pnpm run agent:env-doctor`（修复加 `--fix`）；`pnpm run clean` 清产物与缓存（删 lock 传 `--locks`）。
- **可选远程缓存**：仅在 mise 激活环境设为只读（`TURBO_CACHE="local:rw,remote:r"`），凭据放 `~/.zshrc`，禁入仓库。
- **本地 HTTPS 证书**：`devHttpsPlugin()` 读 `~/.config/greypan/dev-certs/`（`GREYPAN_DEV_CERT_DIR` 可覆写）；首次生成：`mkcert -install && mkdir -p ~/.config/greypan/dev-certs && mkcert -cert-file ~/.config/greypan/dev-certs/localhost.pem -key-file ~/.config/greypan/dev-certs/localhost-key.pem localhost 127.0.0.1 ::1`。

## 客户端权限与生命周期 Hooks

- [`.codex/config.toml`](../../.codex/config.toml) 与 [`.claude/settings.json`](../../.claude/settings.json) 为仓库配置，**沙箱放行不等于用户授权**，改动须遵守 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进)。
- 确定性拦截集中在 `.agents/hooks/`（路径单一事实源 `.agents/hooks/policy.json`）；缺失 git hook dispatcher 时跑 `node scripts/maintenance/install-git-hooks.mjs`。

## 依赖放置与 pnpm 策略

- 变更依赖或 [`pnpm-workspace.yaml`](../../pnpm-workspace.yaml) 策略须按 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进) 取得授权；auth/registry 仅放根 `.npmrc`。
- **放置**：共享工具链/构建/测试基建放根 `devDependencies`；框架专属放所属包 `devDependencies`；运行时放 `dependencies`；消费者提供放 `peerDependencies`（私有包 `peerDependencies` 须镜像到 `devDependencies`）。
- **版本**：内部统一用 `catalog:`；公开包 `peerDependencies` 写显式 semver 范围，公开包间内部依赖用 `workspace:^`。
