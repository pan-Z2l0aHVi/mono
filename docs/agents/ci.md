# CI 门控与缓存边界

workflow 触发面、权限与矩阵以 `.github/workflows/*.yml` 为准；本文仅记不可从配置推导的约束。

- **跨 workflow 拓扑门禁**：[`.github/scripts/lib/workflow-topology.mjs`](../../.github/scripts/lib/workflow-topology.mjs) 断言跨 workflow 不变量（含 Wails 发布矩阵为验证矩阵子集、第三方 Action 固定 40 位 SHA、高频纯脚本 job 兼容 Node 20.11+ LTS），改 workflow 须通过 `test-scripts`。
- **并发与缓存纪律**：`ci.yml` 的 `turbo test --concurrency=2` 勿调高；共享 Actions 缓存由 `ci.yml` 预热 job 单写、其余只读，裁剪由独立 [`.github/workflows/cache-prune.yml`](../../.github/workflows/cache-prune.yml) 执行以保持 `ci.yml` 只读。冷缓存超时可在 `main` 触发 `workflow_dispatch`（`warm_only: true`）预热。
- **发布流禁用未签名 Remote Cache**：`wails-release.yml`、`npm-publish.yml`、`deploy-pages.yml`、`extensions-release.yml`、`backend-images.yml`、`backend-deploy.yml` 始终从源码干净构建。
- **外部绑定与路由契约**：[`npm-publish.yml`](../../.github/workflows/npm-publish.yml) 路径与 npm Trusted Publishing 绑定，重命名须同步 npm 侧；Pages demo 深层链接依赖 404 回退，建路由器前恢复 `redirect`。
- **PR 元数据重跑与审查**：改 PR 标题/元数据会触发完整 CI 重跑，须遵守 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进)；审查判据见 [`review.md`](./review.md)、[ADR-0011](../adr/0011-codex-review-gate.md) 与 [`.github/pr-review/README.md`](../../.github/pr-review/README.md)。
- **Wails 验证门控**：[`.github/scripts/resolve-wails-verify.mjs`](../../.github/scripts/resolve-wails-verify.mjs) 按严格白名单 fail-closed 决定 `should_build`（发版分支 `changeset-release/main` 触及 `apps/interweave/**` 时强制构建）；`wails-verify.yml` 与 `wails-release.yml` 均由 `build-linux` 单次构建并分发前端产物，`macOS`/`Windows` 跳过 `pnpm install`。
- **定时安全巡检与自托管 macOS 开关**：[`.github/workflows/security-audit.yml`](../../.github/workflows/security-audit.yml) 仅每周定时只读巡检（`pnpm audit` + `govulncheck`），刻意不引入 `dependabot.yml`；仓库变量 `WAILS_USE_SELF_HOSTED_MACOS=true` 时路由至自托管 ARM64 macOS runner（跳过远端 cache 读写、`schedule` 周期预热跳过 macOS 腿、由 `cache-prune.yml` 自动清理历史远端 macOS Go 缓存，并在 release 隔离 `GOCACHE`），未设则回落 `macos-26`。
