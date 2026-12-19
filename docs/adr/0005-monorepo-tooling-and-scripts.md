# ADR-0005: 脚本执行面、依赖拓扑门禁与 monorepo-kit 链协议

- **Date**: 2026-10-29
- **Status**: 已接受

## 1. 仓库脚本执行面与依赖拓扑门禁

- **按执行面组织**：根 `scripts/` 分为 `checks/`（门禁薄入口）、`policies/`（与本仓事实绑定的检查实例/工厂）、`workflow/` 与 `maintenance/`（提交发布与维护），`lib/` 仅保留 Node 启动前求值（如 `.mise.toml` `[env]` 模板）的 bootstrap helper。
- **只读与 fail-closed 契约**：所有检查门禁只读取状态、不在检查阶段改写文件；遇到 Git 或文件发现失败等异常时必须 fail-closed 非零退出，不允许静默跳过。
- **Layer-1 Manifest 依赖边界门禁**：workspace 包依赖边界仅在 `package.json` JSON 拓扑层校验全图（含 `devDependencies`）零循环依赖、公开包运行时/peer/optional 禁引私有包（`devDependencies` 豁免）以及 `packages/*` 禁引 `apps/*`；不自研源码级 AST import 扫描器或深层导入白名单，源码级隔离由 `pnpm` 严格模式与 `tsc` 兜底。

## 2. @greypan/monorepo-kit 包边界与目录结构

- **仓库事实零耦合**：`packages/monorepo-kit`（`private: true`，不进发布与 changeset 版本面）只保留任何 pnpm monorepo 通用的能力与判定；判断归属的唯一准则是**代码是否知道本仓的名字、路径或数据**——知道的留在 `scripts/policies/` 经参数注入，不知道的收进包内。
- **入口与分区**：包 `exports` 仅暴露 `.`（Node 脚本）、`./vite`（Vite 求值期适配）与 `./a11y`（无障碍校验入口），不开放按目录粒度的通配子路径。`src/` 下一个能力一个目录（`index.ts` 为对外面，包内跨目录引用指到具体文件防成环）；`runner/` 仅保留链协议；`shared/` 仅留仓库根定位等纯函数。门禁消费 `vp pack` 产物，提交前/CI 须先构建防跑在旧 `dist/` 上。

## 3. 嵌套 run 链协议与零配置端口插件

复用 `@greypan/js-kit` 已冻结的 `definePlugin()` 函数闭包组合与 `andThen`（Rust `Result::and_then` 语义）范式，不另建注册表或列表聚合协议：

- **唯一组合面与单基座**：`run`（签名 `() => Promise<Result<void, string>>`）是跨插件唯一重名键，每个判定通过 `defineRunner()` 起头并用 `.use()` 自带所需能力（不向触发层暴露未收窄的底层能力），`run` 执行顺序即 `.use()` 顺序，首个 `Err` 短路；仓库事实经 `.make({ root, env })` 注入，判据参数经 `defineXxx(options)` 传入。
- **归因与分层入口**：失败以域名前缀（`go:`、`git:`、`turbo:`、`md:`、`changeset:`、`pack:`、`script:`、`i18n:`、`theme:`、`ts:`、`deps:`）与链尾 `defineCatch()`（`throw:`）归因；包内禁止直接写 `stdout`/`stderr`，成功静默通过（不维护只读语料指纹报表）。`.vite-hooks/pre-commit` 先以 `vp staged --no-concurrent` 完成暂存文件的 autofix 与 `cspell` 检查，再交由 `check-pre-commit` 单条短路链执行仓级策略；`check-policy` 先跑 `fullCheckout`，再逐项独立收集全部失败以便单轮 CI 暴露所有违规。
- **确定性端口分槽插件**：`./vite` 导出的 `testPorts` 基于工作区根路径（兼容 linked worktree）的 SHA-256 哈希确定性分槽至 `23410..49140`（10 端口宽槽位，避开 macOS 默认临时端口段），并统一写入 `host: '127.0.0.1'` 与 `strictPort: false` 自动退避兜底，淘汰静态端口表与调用点扫描门禁。

## 后果

- 通用检查能力与本仓策略彻底解耦，能力测试进入 turbo 依赖图并行缓存。
- 漏 `.use()` 属于装配期遗漏，由入口比对与 review 兜底。
