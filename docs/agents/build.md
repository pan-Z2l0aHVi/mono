# 构建、打包与 Lint 边界

配置与导出表以各包 `package.json`、`vite.config.ts` 和 `turbo.json` 为准；本文仅记无法从配置推导的构建与 lint 陷阱。

## 命令与上游依赖

- **走 Turbo 保证 `^build`**：可构建包的 build/test 用 `pnpm exec turbo <task> --filter=@greypan/<name>`（裸 `pnpm --filter` 会绕过上游 `dist`）；包内非 turbo 脚本才用 `pnpm --filter`。
- **发包产物核验**：改公开包 `exports`/`files`/`sideEffects`/依赖/`license` 或构建输出后跑 `pnpm run check-pack`；包级 `turbo.json` 覆写 `env`/`dependsOn`/`inputs` 时须用 `"$TURBO_EXTENDS$"` 继承（`turbo-cache-invariant` 守卫）。本地模拟 CI 无 sourcemap 发包运行 `CI=true pnpm exec turbo build --filter='./packages/*' && CI=true pnpm run check-pack`。全仓 `vite.config.ts` 将空串/`0`/`false` 均视作非 CI（已依赖 `@greypan/monorepo-kit` 的包/应用复用 `resolveBuildEnv()` / `resolveAppLogLevel()` / `baseTestConfig()`）。
- **静默与全量日志**：构建期本地默认 `warn` 静默资产清单（`CI` 或 `MONO_VERBOSE_LOGS` 开启时输出完整体积表）；测试期本地与 CI 均默认紧凑（`agent` reporter + `silent: 'passed-only'`），仅显式开启 `MONO_VERBOSE_LOGS` 时展开（`CI` 与 `MONO_VERBOSE_LOGS` 均将空串/`0`/`false` 视作关闭）。需完整产物体积表或全量测试日志时传 `MONO_VERBOSE_LOGS=1 pnpm exec turbo <build|test> --force --filter=@greypan/<name>`（热缓存须 `--force`）。

## Demo 开发与打包陷阱

- 不调高根 [`turbo.json`](../../turbo.json) 顶层 `concurrency`；仅接入 `depsReload` 的上游包定义 `dev` 脚本；Interweave 由 Wails host 管理前端，不另起重复进程。
- **`vp pack`**：通配子路径导出须保持产物与源码树一一对应、CSS 显式列出；子目录入口键写 `<dir>/index`；纯类型入口逐个显式列出（勿用目录 glob）。真打包的包用正则外部化 `@greypan/*` 与 Node 内置模块。
- **Vue vs React 类型检查**：根 `vp check` 已含 `typeCheck: true`，覆盖 `.ts`/`.tsx`；`.vue` 模板不在其范围内，Vue 应用 build 前须跑 `vue-tsc`（有 project references 用 `--build`，扁平用 `--noEmit`）。
- **浏览器目标**：浏览器端包与应用 `package.json` `browserslist` 须与 `@greypan/monorepo-kit/vite` 的 `BROWSER_LIST` 一致；公开浏览器包 `pack.target` 须与 `BROWSER_TARGET` 一致（`toolchain-guards` 守卫）。
- **浏览器测试端口与 HTTPS**：禁止在 `vite.config.ts` 手写裸端口号，统一用 `@greypan/monorepo-kit/vite` 的 `testPorts()`（多 project 传 `testName`），测试配置保留 `attachmentsDir: '.vitest-attachments'` 与 `test.env.CI`（`toolchain-guards` 守卫）；本地 HTTPS 由 `devHttpsPlugin()` 读 `GREYPAN_DEV_CERT_DIR` 或 `~/.config/greypan/dev-certs/`（见 [`environment.md`](./environment.md)）。

## 生成链路与缓存顺序

- CI 在 Build 前运行 `check-generated` 与 `check-generated-parity` 防原地治愈掩盖失步；`check-codeblocks` 在 Build 后独立编译 `src/generated/**/codeblock/*.ts`。
- 动 `packages/web-ui/docs/` 布局须同步 [`packages/web-ui/turbo.json`](../../packages/web-ui/turbo.json) `test.inputs`。读生成物的 `test` 须通过 `dependsOn` 依赖 `build`；同一 workspace 的 `build` 重写 tracked 生成物时将其排除出 `inputs`。
- **壳文案（wuchale）**：源码写中文、PO 为译文源；**增删壳文案后必须在对应应用目录运行 `pnpm exec wuchale --clean`**（严禁用 `--modify`），由 `catalog.spec.ts` 校验。Vue 文档站 build 传 `--mode build`。

## Lint 与格式化盲区

- 非交互环境跑 `check-code` / `fix-code` 传 `CI=true`；hooks 顺序见 [`workflow.md`](./workflow.md#git-提交与-hooks)。
- **Vue 模板盲区**：oxlint 与 shadcn 规则仅覆盖 `<script>`，不解析 `.vue` 模板；`packages/web-ui` 组件样式为原生 CSS（LightningCSS 转译嵌套）。
