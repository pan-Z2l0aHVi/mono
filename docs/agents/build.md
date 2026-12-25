# 构建、打包与 Lint 边界

各包脚本、配置与导出表直接以对应 `package.json`、`vite.config.ts` 和 `turbo.json` 为准；本文只记无法从配置直接推导的构建与 lint 陷阱。

## 命令与上游依赖

- **走 Turbo 保证 `^build`**：构建或测试可构建包用 `pnpm exec turbo <task> --filter=@greypan/<name>`；裸 `pnpm --filter` 会绕过上游 `dist` 构建，易读到旧产物。包内非 turbo 脚本才直接用 `pnpm --filter`。
- **发布产物核验**：修改公开包的 `exports`、`files`、`sideEffects`、依赖、`license` 或构建输出后运行 `pnpm run check-pack`（执行真实 `pnpm pack` tarball 契约校验）；公开包按 `CI` 环境变量决定 sourcemap（本地非 CI 保留 `.js.map`/`.d.ts.map`，CI 同步关闭 JS 与声明映射，根 `turbo.json` `tasks.build.env` 含 `CI`，包级 `turbo.json` 覆写 `env`/`dependsOn`/`inputs` 时须用 `"$TURBO_EXTENDS$"` 继承，由 `turbo-cache-invariant` 守卫）。本地模拟发包核验运行 `CI=true pnpm exec turbo build --filter='./packages/*' && CI=true pnpm run check-pack`。全仓 `vite.config.ts` 将空串/`0`/`false` 均视作非 CI（已依赖 `@greypan/monorepo-kit` 的包/应用复用 `resolveBuildEnv()` / `resolveAppLogLevel()` / `baseTestConfig()`，底层叶子包保持零新增跨包依赖），浏览器测试消费经 `test.env.CI` 归一化的 `import.meta.env.CI`。
- **构建静默与本地全量调试**：本地构建默认以 `warn` 级别静默 `info` 资产清单（保留全部 `warning` 与 `error`），CI 自动全量输出；本地需查看完整产物体积表时，经 Turbo 传 `MONO_VERBOSE_LOGS=1 pnpm exec turbo build --force --filter=@greypan/<name>`（`MONO_VERBOSE_LOGS` 不入 `globalEnv`，热缓存须加 `--force`），单包直跑传 `MONO_VERBOSE_LOGS=1`。

## Demo 开发与并发

- 不要调高根 [`turbo.json`](../../turbo.json) 的顶层 `concurrency`（会同时放大 `build` 与 `test` 并发）；`dev:*` 并发只在命令行按需覆写。
- 只有需要前端热重载并接入 `depsReload` 的上游包定义 `dev` 脚本；纯测试基建与纯构建期 Vite 插件不设 `dev`（改动后重启宿主由 `^build` 重编）。
- Interweave 由 Wails host 管理嵌套前端，开发时不另起重复前端进程。

## 打包、类型与外部化

- **`vp pack` 陷阱**：含通配子路径导出的包须保持产物与源码树一一对应、扩展名对齐 `exports`（`.js`/`.d.ts`）、CSS 入口显式列出；纯转发 barrel（`export * from`）会被拍平进叶子模块，子目录入口键必须写成 `<dir>/index`（写成 `<dir>` 会落为 `<dir>.js`）；纯类型入口逐个显式列出，不用目录 glob（会导致声明生成慢数倍）。
- **外部化**：真打包的包用正则同时外部化 `@greypan/*`（含子路径）与 Node 内置模块；按源码树产出的包加 `external` 正则无实际效果。
- **共享 `tsconfig`**：修改 [`packages/tsconfig/`](../../packages/tsconfig/) 共享 profile 会影响所有继承方（`pre-push` 会自动升级全量校验）。
- **React vs Vue 应用类型检查不对称**：根 [`vite.config.ts`](../../vite.config.ts) 开启了 `vp check` 的 `typeAware: true, typeCheck: true`，已完整覆盖纯 `.ts`/`.tsx` 应用的类型检查，因此其 `build` 无需额外 `tsc -b`；`.vue` SFC 模板不在 `vp check` 范围内，故 Vue 应用在 `vp build` 前须运行 `vue-tsc`（有 project references 的应用用 `vue-tsc --build`，扁平 tsconfig 用 `vue-tsc --noEmit`）。
- **浏览器目标**：所有浏览器端包与应用的 `package.json` `browserslist` 须与 `@greypan/monorepo-kit/vite` 的 `BROWSER_LIST` 一致（纯 Node 包不纳入）。全部公开浏览器包（`@greypan/web-ui`、`@greypan/browser-kit`、`@greypan/icons`、`@greypan/interweave-extension-sdk`）的 `pack.target` 是构建投影，须与 `BROWSER_TARGET` 保持一致，由 `toolchain-guards` 静态守卫。

## 浏览器测试端口与本地 HTTPS

- **禁止在 `vite.config.ts` 手写裸端口号**：浏览器测试端口统一由 `@greypan/monorepo-kit/vite` 的 `testPorts()` 确定性分配（多 worktree 自动隔离，可选 `GREYPAN_TEST_PORT_OFFSET` 平移）；多 project 配置必须传 `testName`。
- Dev server 不读 `testPorts()`。本地 HTTPS 由 `devHttpsPlugin()` 默认读取 `GREYPAN_DEV_CERT_DIR` 或 `~/.config/greypan/dev-certs/`（见 [`environment.md`](./environment.md)）；CI 无证书时自动退回 HTTP。浏览器测试配置须保留 `attachmentsDir: '.vitest-attachments'`、`test.env.CI` 与多 project `testName`（由 `toolchain-guards` 静态守卫）。

## 生成链路与缓存顺序

- **Build 前只判校验**：CI 在 Build 前运行 `check-generated` 与 `check-generated-parity`，防止 Build 原地治愈掩盖失步；`check-generated-parity` 的 `inputs` 须与其外部 import 同步。
- **片段独立编译在 Build 后**：`check-codeblocks` 检查各文档 demo 的 `src/generated/**/codeblock/*.ts`，片段 import 的 workspace 包导出 `dist`，所以 CI 与 pre-push 都排在 Build 之后；README 摘录与 `.tsx`/`.vue`/`.js` 不在检查面内，失败以 `ts:` 归因。
- **语料与 `test.inputs`**：动 `packages/web-ui/docs/` 布局须同步 [`packages/web-ui/turbo.json`](../../packages/web-ui/turbo.json) 的 `test.inputs`（由 `web-ui-docs-inputs` 策略守护）。
- **读写顺序与缓存防 miss**：读生成物的 `test` 必须通过 `dependsOn` 依赖对应 `build`（`inputs` 不建立先后）；同一 workspace 的 `build` 会重写 tracked 生成物时，必须将该产物排除出同类 `inputs`，仅保留真正上游源文件。
- **壳文案（wuchale）**：源码只写中文，PO 是入库译文源；dev/build 只编译不抽取。**增删壳文案后必须在对应应用目录运行 `pnpm exec wuchale --clean`**（严禁用 `--modify`），由各应用 `catalog.spec.ts` 校验中英同步与无废弃条目。Vue 文档站 build 显式传 `--mode build`。

## Lint 与格式化盲区

- 非交互环境运行 `check-code` / `fix-code` 传 `CI=true` 关闭 vp 提示；`.vite-hooks/pre-commit` 自动修复与门禁顺序见 [`workflow.md`](./workflow.md#git-提交与-hooks)。
- **Vue 模板盲区**：oxlint 与 shadcn 规则不解析 `.vue` 模板（仅覆盖 `<script>` 块），模板内 class 与内联样式无 JS lint 覆盖。
- `packages/web-ui` 组件样式为原生 CSS，由 LightningCSS 转译嵌套，优先写原生嵌套。
