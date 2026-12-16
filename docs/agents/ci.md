# CI 门控与缓存边界

workflow 的触发面、权限、job 拓扑与矩阵直接以 `.github/workflows/*.yml` 为准；本文只记无法从配置直接推导的约束。

- **跨 workflow 拓扑门禁**：[`.github/scripts/lib/workflow-topology.mjs`](../../.github/scripts/lib/workflow-topology.mjs) 及其测试断言跨 workflow 不变量（含 Wails 发布矩阵为验证矩阵子集：当前 release 仅发 macOS/Windows，verify 覆盖 macOS/Windows/Linux），改 workflow 须同步通过 `test-scripts`。
- **CI 两段式并行拓扑**：`check` 是 ruleset 注册的唯一测试类 required context，须对前置 `fast-check` 保持 fail-closed（`fast-check` 失败时 `check` 必须标红而非被 GitHub 计为 skipped 放行），不可擅自改为纯 `needs` 默认跳过语义。
- **CI 测试并发上限**：`ci.yml` 的 `turbo test --concurrency=2` 用于避免 runner CPU 争抢导致等待超时，勿轻易调高。
- **GitHub Actions 缓存单写多读与自动裁剪**：仅 `ci.yml` 预热 job 写共享缓存基线（含 `gobuild-v2-` 下 production 与非 production `go test -c` 双模式 `GOCACHE` 预热），其余 PR、验证与发布 workflow 保持只读，不写 PR 私有大副本；独立低频工作流 [`.github/workflows/cache-prune.yml`](../../.github/workflows/cache-prune.yml) 在 `main` 基线预热 `workflow_run` 完成后（或人工 `workflow_dispatch`）运行 [`.github/scripts/prune-caches.mjs`](../../.github/scripts/prune-caches.mjs)，仅裁剪 `refs/heads/main` 受管分桶中超出最近访问前 2 条且超过 15 分钟保护窗口的冗余缓存，隔离 `actions: write` 权限以维持 `ci.yml` 全文件只读。冷缓存超时时先在 `main` 触发 `workflow_dispatch`（`warm_only: true`）预热，或将大依赖 / `.mise.toml` 升级拆独立小 PR 合入 `main` 预热，不盲目拉大 `timeout-minutes`。
- **发布流禁用未签名 Remote Cache**：`wails-release.yml`、`npm-publish.yml` 与 `deploy-pages.yml` 不得接入共享 Vercel Remote Cache，始终从源码干净构建。
- **Pages 深层链接契约**：Pages demo 的 History 路由深层链接依赖 404 回退，应用须在建路由器前恢复 `redirect`。
- **npm Trusted Publishing 路径绑定**：[`npm-publish.yml`](../../.github/workflows/npm-publish.yml) 与 npm 侧 Trusted Publishing 绑定了 workflow 文件路径，重命名须同步更新 npm 侧注册。
- **PR 元数据重跑成本**：编辑 PR 标题或元数据会触发完整 CI 重跑；修改 PR 标题或合并/发布操作须遵守 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进)。PR 审查判据见 [`review.md`](./review.md)、[ADR-0011](../adr/0011-codex-review-gate.md) 与 [`.github/pr-review/README.md`](../../.github/pr-review/README.md)。
- **第三方 Action 固定 SHA 维护**：工作流与复合 action 中的第三方 GitHub Action 均固定为 40 位 commit SHA；当前未配置自动轮换机器人，后续升级需人工解析 tag 对应的提交 SHA 并同步更新 `workflow-topology.test.mjs`。
- **重型构建验证非构建输入排除**：`wails-verify.yml` 与 `backend-verify.yml` 在全部正向 `paths` 之后追加全局文档/单测排除（与 `turbo.json` `tasks.build.inputs`、`apps/*-server/.dockerignore` 同源，由 `workflow-topology.test.mjs` 守卫）；`apps/interweave/*_test.go` 因三端 `go test .` 校验保留触发，后续若有包将 `.md` 作为构建期输入须在其后显式加回正向路径。
- **Wails 轻量语义门禁**：`wails-verify.yml` 的 `metadata` job 通过零依赖脚本 [`.github/scripts/resolve-wails-verify.mjs`](../../.github/scripts/resolve-wails-verify.mjs)（`git cat-file -p HEAD` 浅克隆校验 + 根 `package.json`/`turbo.json` 严格白名单）输出 `should_build`，`build` 按 `needs.metadata.outputs.should_build != 'false'` fail-closed 门控；非白名单改动（含 `pnpm-lock.yaml`、`pnpm-workspace.yaml` 与生命周期脚本）或任意异常均回落执行完整三端构建。
