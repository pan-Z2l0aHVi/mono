# 构建、打包与 Lint 边界

各包脚本、配置与导出表直接以对应 `package.json`、`vite.config.ts` 和 `turbo.json` 为准；本文只记无法从配置直接推导的构建与 lint 陷阱。

## 命令与上游依赖

- **走 Turbo 保证 `^build`**：构建或测试可构建包用 `pnpm exec turbo <task> --filter=@greypan/<name>`；裸 `pnpm --filter` 会绕过上游 `dist` 构建，易读到旧产物。包内非 turbo 脚本才直接用 `pnpm --filter`。
- **发布产物核验**：修改公开包的 `exports`、`files`、`sideEffects`、依赖、`license` 或构建输出后运行 `pnpm run check-pack`（执行真实 `pnpm pack` tarball 契约校验）；公开包按 `CI` 环境变量决定 sourcemap（本地非 CI 保留 `.js.map`/`.d.ts.map`，CI 同步关闭 JS 与声明映射，根 `turbo.json` `tasks.build.env` 含 `CI` 使本地与 CI 缓存有意隔离）。本地模拟发包核验运行 `CI=true pnpm exec turbo build --filter='./packages/*' && CI=true pnpm run check-pack`。全仓 `vite.config.ts` 将空串/`0`/`false` 均视作非 CI（勿用裸 `Boolean(process.env.CI)`），浏览器测试消费经 `test.env.CI` 归一化的 `import.meta.env.CI`。
- **构建静默与本地全量调试**：本地构建默认以 `warn` 级别静默 `info` 资产清单（保留全部 `warning` 与 `error`），CI 自动全量输出；本地需查看完整产物体积表时，经 Turbo 传 `MONO_VERBOSE_LOGS=1 pnpm exec turbo build --force --filter=@greypan/<name>`（`MONO_VERBOSE_LOGS` 不入 `globalEnv`，热缓存须加 `--force`），单包直跑传 `MONO_VERBOSE_LOGS=1`。

## Demo 开发与并发

- 不要调高根 [`turbo.json`](../../turbo.json) 的顶层 `concurrency`（会同时放大 `build` 与 `test` 并发）；`dev:*` 并发只在命令行按需覆写。
- 只有需要前端热重载并接入 `depsReload` 的上游包定义 `dev` 脚本；纯测试基建与纯构建期 Vite 插件不设 `dev`（改动后重启宿主由 `^build` 重编）。
- **禁止使用 `turbo watch`**：它会监听 Git 控制文件，在切换分支或 agent 写工作树时误触发全量 dev 重启。
- Interweave 由 Wails host 管理嵌套前端，开发时不另起重复前端进程。

## 打包、类型与外部化

- **`vp pack` 陷阱**：含通配子路径导出的包须保持产物与源码树一一对应、扩展名对齐 `exports`（`.js`/`.d.ts`）、CSS 入口显式列出；纯转发 barrel（`export * from`）会被拍平进叶子模块，子目录入口键必须写成 `<dir>/index`（写成 `<dir>` 会落为 `<dir>.js`）；纯类型入口逐个显式列出，不用目录 glob（会导致声明生成慢数倍）。
- **外部化**：真打包的包用正则同时外部化 `@greypan/*`（含子路径）与 Node 内置模块；按源码树产出的包加 `external` 正则无实际效果。
- **共享 `tsconfig`**：修改 [`packages/tsconfig/`](../../packages/tsconfig/) 共享 profile 会影响所有继承方（`pre-push` 会自动升级全量校验）。
- **React vs Vue 应用类型检查不对称**：根 [`vite.config.ts`](../../vite.config.ts) 开启了 `vp check` 的 `typeAware: true, typeCheck: true`，已完整覆盖纯 `.ts`/`.tsx` 应用（如 `apps/react-web-ui-demo`）的类型检查，因此其 `build` 脚本只跑 `vp build`，无需额外 `tsc -b`；Vue 应用（`apps/vue-web-ui-demo`、`apps/dev-kit-demo`、`apps/interweave/frontend`）的 `.vue` SFC 模板不在 `vp check` 类型检查范围内，故在 `build` 前显式串联 `vue-tsc --build`。
- **浏览器目标**：消费方 manifest 的 `browserslist` 是声明事实源——`@greypan/web-ui`、`@greypan/browser-kit`、`@greypan/react-web-ui-demo`、`@greypan/vue-web-ui-demo`、`@greypan/dev-kit-demo`、`@greypan/interweave-frontend`；纯 Node 包不纳入。`@greypan/web-ui`（[`packages/web-ui/vite.config.ts`](../../packages/web-ui/vite.config.ts)）与 `@greypan/browser-kit`（[`packages/browser-kit/vite.config.ts`](../../packages/browser-kit/vite.config.ts)）的 `pack.target` 是构建投影（产物实际生效的是它们），改目标时必须与各 manifest 的 `browserslist` 同提交同步。查目标读 manifest，不在此处复制版本号。

## 浏览器测试端口与本地 HTTPS

- **禁止在 `vite.config.ts` 手写裸端口号**：浏览器测试端口统一由 `@greypan/monorepo-kit/vite` 的 `testPorts()` 确定性分配（多 worktree 自动隔离，可选 `GREYPAN_TEST_PORT_OFFSET` 平移）；多 project 配置必须传 `testName`。
- Dev server 不读 `testPorts()`。本地 HTTPS 由 `devHttpsPlugin()` 读取 `~/.config/greypan/dev-certs/`（见 [`environment.md`](./environment.md)）；CI 无证书时自动退回 HTTP。

## 生成链路与缓存顺序

- **Build 前只判校验**：CI 在 Build 前运行 `check-generated` 与 `check-generated-parity`，防止 Build 原地治愈掩盖失步；`check-generated-parity` 的 `inputs` 须与其外部 import 同步。
- **片段独立编译在 Build 后**：`check-codeblocks` 检查三个文档 demo 的 `src/generated/**/codeblock/*.ts`，片段 import 的 workspace 包导出 `dist`，所以 CI 与 pre-push 都排在 Build 之后；README 摘录与 `.tsx`/`.vue`/`.js` 不在检查面内，失败以 `ts:` 归因。
- **语料与 `test.inputs`**：动 `packages/web-ui/docs/` 布局须同步 [`packages/web-ui/turbo.json`](../../packages/web-ui/turbo.json) 的 `test.inputs`（由 `web-ui-docs-inputs` 策略守护）。
- **读写顺序与缓存防 miss**：读生成物的 `test` 必须通过 `dependsOn` 依赖对应 `build`（`inputs` 不建立先后）；同一 workspace 的 `build` 会重写 tracked 生成物时，必须将该产物排除出同类 `inputs`，仅保留真正上游源文件。
- **壳文案（wuchale）**：源码只写中文，PO 是入库译文源；dev/build 只编译不抽取。**增删壳文案后必须在对应应用目录运行 `pnpm exec wuchale --clean`**（严禁用 `--modify`），由各应用 `catalog.spec.ts` 校验中英同步与无废弃条目。Vue 文档站 build 显式传 `--mode build`。

## Lint 与格式化盲区

- 非交互环境运行 `check-code` / `fix-code` 传 `CI=true` 关闭 vp 提示；`.vite-hooks/pre-commit` 先运行 `vp staged --no-concurrent` 对暂存文件自动修复格式化/lint 并校验 `cspell`，随后运行的 `check-pre-commit` 只判定不改写（详见 [`workflow.md`](./workflow.md#git-提交与-hooks)）。
- **Vue 模板盲区**：oxlint 与 shadcn 规则不解析 `.vue` 模板（仅覆盖 `<script>` 块），模板内 class 与内联样式无 JS lint 覆盖；不要把 `.vue` 加进 `lint.ignorePatterns`（会连 `<script>` 一起丢掉）。
- `packages/web-ui` 组件样式为原生 CSS，由 LightningCSS 转译嵌套，优先写原生嵌套。
