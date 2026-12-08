<!-- corpus-status: reference -->

# dev-kit-demo 文档代码与交互 Demo 割裂问题调研报告

> 状态：非权威参考（背景调研笔记；具体实现以源码与方案为准）。

## 1. 现状与根因

### 1.1 md-to-meta 的两种模式：exec: [] 与 exec: ['vue' | 'tsx']

- **`exec` 的唯一职责**：在 `packages/md-to-meta/src/types.ts`（`MdToMetaOptions.exec`，L59–L60）与 `packages/md-to-meta/src/markdown.ts`（`blockNode` 的 `case 'code'`，L260–L261）中，`exec` 只决定哪些语言的代码围栏在生成的 `*.meta.js` 中附带静态动态导入 `load: () => import('./codeblock/<hash>.<ext>')`（由 `packages/md-to-meta/src/render.ts:33` 序列化）。
- **`web-ui-demo`（`exec: ['vue']` / `exec: ['tsx']`）**：
  - `apps/vue-web-ui-demo/vite.config.ts:31` 配置 `exec: ['vue']`，`apps/react-web-ui-demo/vite.config.ts:26` 配置 `exec: ['tsx']`。
  - 文档（如 `packages/web-ui/docs/button.CN.md:21-47`）中直接书写完整的、默认导出组件的可运行 SFC / TSX。
  - 宿主 `Codeblock` 组件（`apps/vue-web-ui-demo/src/components/codeblock/index.vue:39-41, 85-90` 与 `apps/react-web-ui-demo/src/components/codeblock/index.tsx:37-51, 86`）通过 `createCodeblockController`（`packages/doc-demo-kit/src/codeblock.ts:288`）取出 `snapshot.preview?.load`，配合 `createThunkCache` 异步挂载为真实交互组件。
- **`dev-kit-demo`（`exec: []`）**：
  - `apps/dev-kit-demo/vite.config.ts:26, 34, 40, 46` 对 `js-kit`、`browser-kit`、`deps-reload`、`unplugin-web-components` 均配置 `exec: []`，因此生成的 `*.meta.js` 中所有 `codeblock` 节点均不带 `load`。
  - 宿主通过围栏 `meta` 里的 `demo=<id>`（由 `packages/doc-demo-kit/src/examples.ts:76-110` 的 `parseDemoId` 与 `fenceGroupInfo` 提取）在 `apps/dev-kit-demo/src/components/codeblock/index.vue:63-67` 中拼接 `${docKey}#${demoId}`，到 `apps/dev-kit-demo/src/demos/registry.ts:5-23` 的 `DEMO_REGISTRY` 手动映射并加载 `src/demos/` 下的 Vue SFC。
  - 三方对齐靠 `apps/dev-kit-demo/src/__tests__/example-docs.spec.ts:95-136` 的契约测试兜底（`.md` / `.CN.md` / `DEMO_REGISTRY` 必须一一对应）。

### 1.2 既然文档只展示代码字符串，为什么还要将 codeblock/*.ts 落盘？

在 `packages/md-to-meta/src/markdown.ts:251-261` 中，**所有**围栏无论是否命中 `exec` 都会落盘为 `codeblock/<sha256-12>.<ext>`（并写入 `MetaNode.path`）。仅靠 `*.meta.js` 里的 HTML 字符串无法替代落盘文件，原因有二：

1. **`check-codeblocks` 独立类型编译门控（核心原因）**：
   - 根脚本 `check-codeblocks`（`scripts/checks/check-codeblocks.mjs:11-14` → `scripts/policies/codeblock-typecheck.mjs:9-12` → `packages/monorepo-kit/src/exec/codeblock-typecheck.ts:102-129`）会扫描三个 demo 站的 `src/generated/**/codeblock/*.ts`（排除 `readme/`），以 `--strict --noEmit --moduleDetection force` 独立调用 `tsc` 编译每一份 `.ts` 片段（`SNIPPET_TSC_ARGS`，L21–L47）。
   - 若只保留高亮 HTML 字符串，`.ts` 文档示例代码将失去编译期类型校验，API 签名变更时文档示例会静默腐烂。
   - 注：`.vue` / `.tsx` / `.js` 目前不在 `check-codeblocks` 的扫描范围内（见 `docs/agents/build.md:32` 与 `codeblock-typecheck.ts:73`）。
2. **「Markdown 围栏 = 落盘源码 = 页面 `<pre>`」同源契约与去重**：
   - `packages/doc-demo-kit/src/testing.ts:78-137`（`runExampleDocsContractTests`）强制校验落盘文件与 Markdown 围栏逐字节一致（仅差行尾换行），以及 `visibleText(block.content)` 与围栏原文一致。
   - 按内容寻址（`sha256Prefix12`）使中英文文档或跨文档相同代码共享同一文件，减少 diff 噪音（`packages/md-to-meta/src/generate.ts:52-76`）。

### 1.3 dev-kit-demo 17 个手写 Demo 的交互形态分类统计

经逐一检查 `apps/dev-kit-demo/src/demos/` 下全部 17 个 Vue SFC（总计 992 行），按交互复杂度可分为 4 类：

| 类别                                       | 数量 | 涉及 Demo（`apps/dev-kit-demo/src/demos/`）                                                                                                                                                                                                    | 核心交互特征                                                                                                                         |
| ------------------------------------------ | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **A. 表单输入实时求值（Playground）**      | 5    | `js-kit/url/UrlPlaygroundDemo.vue`、`js-kit/number/NumberHelpersDemo.vue`、`js-kit/string/FileExtensionDemo.vue`、`js-kit/paradigm/ResultFlowDemo.vue`、`js-kit/plugin-system/PluginComposeDemo.vue`                                           | 绑定 `input` / `checkbox` 到纯函数调用，实时计算返回值与异常提示                                                                     |
| **B. 环境只读检测面板**                    | 1    | `browser-kit/env/EnvDemo.vue`                                                                                                                                                                                                                  | 无输入，读取 `env.*` 17 个布尔属性并以响应式网格状态高亮展示                                                                         |
| **C. 状态机 / 异步回调 / 定时器 / 日志流** | 6    | `js-kit/shortcut/SafeCallDemo.vue`、`js-kit/plugin-system/BatchEmitterDemo.vue`、`js-kit/plugin-system/AckQueueDemo.vue`、`js-kit/timer/TimerPlaygroundDemo.vue`、`browser-kit/storage/StorageDemo.vue`、`browser-kit/tracker/TrackerDemo.vue` | 需多按钮驱动状态流转、拦截回调/内存 `transport` 输出时间线日志、以及 `onBeforeUnmount` / `watchEffect` 资源清理                      |
| **D. 强浏览器 DOM/BOM/沙箱副作用**         | 5    | `browser-kit/copy/CopyDemo.vue`、`browser-kit/dom/DomDemo.vue`、`browser-kit/file/FileDemo.vue`、`browser-kit/shortcut/EventShortcutDemo.vue`、`browser-kit/history-nav/HistoryNavDemo.vue`                                                    | 涉及剪贴板写入、`window` `resize`/`scroll`/`keydown` 事件监听与解绑、Base64/图片尺寸解析与文件下载、同源 `<iframe>` 沙箱隔离路由历史 |

---

## 2. 可行方案对比

### 方案 A：Markdown 内直接写可执行 SFC（exec: ['vue']）或带标记的代码块裁剪

- **机制**：像 `vue-web-ui-demo` 一样将 `exec` 设为 `['vue']`；或在 `md-to-meta` 新增“裁剪标记”（如 `#region snippet` / `// ---cut---`），落盘完整 `.vue` 供运行、高亮 HTML 只展示核心片段。
- **对 `md-to-meta` / `check-codeblocks` 的改造**：
  - 若不裁剪：直接改 `vite.config.ts` 的 `exec: ['vue']`，无需改 `md-to-meta`；但 **`.vue` 文件不会被 `check-codeblocks` 检查**（`codeblock-typecheck.ts:73` 只认 `.ts`），且失去了 `ts`/`js` 双语切换（`TS_JS_FLAVORS`）与纯 TS 片段的简洁性。
  - 若支持裁剪：需打破 `md-to-meta` 当前“解析器零业务契约、落盘文件与高亮文本逐字节同源”的设计边界（`ADR-0006`、`packages/md-to-meta/src/markdown.ts:285-286`），且 `runExampleDocsContractTests`（`packages/doc-demo-kit/src/testing.ts:94-97, 126-129`）会直接报错，必须重写同源契约与测试。
- **覆盖度与可读性**：理论上可覆盖 16/17（`HistoryNavDemo.vue` 仍需独立 `sandbox/history-nav.html` 入口），但会把大量 Vue 模板/Tailwind 类名/状态管理样板塞进工具库 API 文档，**严重损害 `js-kit`/`browser-kit` 这类纯逻辑库文档的可读性**。

### 方案 B：通用代码执行容器 + Markdown meta 注入（exec: ['ts'] 或元信息驱动）

- **机制**：`dev-kit-demo` 保持文档写纯 `ts`/`js` 代码，通过通用容器（如 `<ConsoleRunner>`）在浏览器内直接执行导出的代码块（配置 `exec: ['ts']` 并用 `load()` 动态导入，或基于 `meta` 注入），拦截 `console.log`、返回值与异步错误并渲染输出面板；甚至为简单函数提供参数表单。
- **对 `md-to-meta` / `check-codeblocks` 的改造**：
  - 配置 `exec: ['ts']` 即可让 `codeblock/*.ts` 自动带 `load: () => import(...)`，**`md-to-meta` 零改动**，`check-codeblocks` 依然有效（前提是围栏内有导出或可执行语句，且注意当前部分文档仅写 `console.log(...)` 顶层副作用，若被 `createThunkCache` / ES 模块缓存，二次点击重跑需约定导出 `run()` 函数而非顶层执行）。
  - 需处理浏览器安全与副作用：如 `tracker.md`、`history-nav.md`、`shortcut.md` 等示例若在主页面直接跑，会污染当前页路由、全局监听或遗留未清理定时器（缺乏组件 `onBeforeUnmount` 生命周期）。
- **覆盖度**：**极低（约 1–3 / 17，或仅能作“静态输出预览”补充）**。
  - `A` 类（5 个）需要交互式输入框实时试算不同参数，单纯打印一次 `console.log` 交互感远不如现有 Playground；
  - `C`/`D` 类（11 个）依赖多按钮状态机、回调日志流、事件解绑或 `iframe` 沙箱，通用 `console.log` 执行器无法承载。

### 方案 C：以 Demo 源码为单源注入 Markdown（或 md-to-meta 支持源码片段引入）

- **机制**：在 `md-to-meta` 中增加自定义 directive / include 语法（如 `<<< @/demos/...#region`），文档构建期从独立 `.ts` 或 `.vue` 文件抽取代码片段写入围栏。
- **对 `md-to-meta` / `check-codeblocks` 的改造**：
  - 违反 `ADR-0006` 与 `packages/md-to-meta/src/markdown.ts:285-286` 的核心定位（“只认 CommonMark 结构与围栏”、“`parseMarkdown` 是无文件系统 IO 的纯函数”，`packages/md-to-meta/src/runtime.ts` 也在浏览器端复用 `parseMarkdown`）。
  - 需要改造 `runExampleDocsContractTests`（`packages/doc-demo-kit/src/testing.ts:40-57`）中直接读取 `.md` 围栏正则做逐字节比对的逻辑；同时 `packages/js-kit/docs/*.md`、`packages/browser-kit/docs/*.md` 是独立包内的原生 Markdown，直接引用 `apps/dev-kit-demo/src/demos/` 路径会造成**包反向耦合具体 app 目录结构**（违背跨 workspace 依赖方向）。
- **覆盖度**：即便实现，Vue SFC 的 `<script setup>` 绑定了 `ref`/`computed` 响应式状态，直接抽出来当库用法示例仍夹杂框架胶水代码，无法直接替代简洁的 `ts`/`js` 用法示例。

### 方案 D：现状保留 + 轻量级容器/Playground 壳抽离（推荐）

- **机制**：保持「Markdown 写最小可运行 `ts`/`js` 用法示例（受 `check-codeblocks` 守护）+ `src/demos/` 写交互式 Playground」的双轨定位，只消除 `src/demos/` 内部的 UI 样板重复，并按需为“纯表达式/日志流”类示例抽离轻量共用组件（例如统一的日志面板、输入-输出校验卡片）。
- **对 `md-to-meta` / `check-codeblocks` 的改造**：**零改动**，完全兼容 `ADR-0006`、同源契约与 `check-codeblocks`。
- **覆盖度**：**17 / 17 全覆盖**。文档保持纯 `ts`/`js` 高可读性与 `TS`/`JS` 切换；交互区保持最佳用户体验与生命周期安全。

---

## 3. 结论与推荐路径

### 3.1 为什么“双轨并存”在工具库文档站中是合理而非事故

- `web-ui-demo` 的被测对象本身就是 **UI 组件**，示例源码即最终呈现的 UI，因此“源码 = 运行时预览”天然合一（`exec: ['vue']` / `exec: ['tsx']`）。
- `dev-kit-demo` 的被测对象是 **无 UI 的 TS 工具函数与浏览器 BOM/DOM 工具**（`@greypan/js-kit`、`@greypan/browser-kit`）。用户读文档想看的是 **10 行以内干净的 `ts`/`js` API 调用**（且通过 `codeblock/*.ts` 接受 `check-codeblocks` 严格编译），而在页面上方交互区想体验的是 **带表单、按钮、状态机与安全清理的 Playground**。强行把二者合二为一（方案 A 或 C），要么污染文档可读性并丢失 `.ts` 编译检查，要么把通用引擎耦合进 app 路径。

### 3.2 场景划分与最务实的演进建议

1. **保持当前 `md-to-meta` 边界与 `exec: []` + `demo=<id>` 机制不动**：
   - 不建议在 `md-to-meta` 引入源码裁剪、include directive 或强行 `exec: ['vue']`。
2. **仅对“纯控制台演示”场景（可选）补一个轻量通用执行器**：
   - 如果未来新增**纯计算/无 UI 交互需求**的 `js-kit` 小工具文档，且不想手写 Vue 组件，可在 `dev-kit-demo` 内部按需开启 `exec: ['ts']` + 仅针对特定 `meta`（如 `runnable`）挂载一个通用的 `<TsConsoleRunner>`（捕获 `console.log` 与返回值），但这**不能替代**现有的 17 个交互式 Demo。
3. **在 `apps/dev-kit-demo/src/demos/` 内部做轻量抽象收口（立即可行、零架构风险）**：
   - 现有 17 个 Demo 总共仅 992 行，其中大量重复的是输入框/结果区/日志列表的 Tailwind 样板（如 `SafeCallDemo.vue`、`BatchEmitterDemo.vue`、`AckQueueDemo.vue`、`EventShortcutDemo.vue`、`TrackerDemo.vue` 都有相似的等宽日志列表；`UrlPlaygroundDemo.vue`、`FileExtensionDemo.vue`、`ResultFlowDemo.vue` 都有相似的“输入 → 结果/红框报错”结构）。
   - 抽离 2–3 个轻量局部 UI 组件（如 `DemoLogPanel.vue`、`DemoResultBox.vue`）即可显著减少手写样板代码，同时保留每个 Demo 完整的交互表达力、TS 类型安全与 `onBeforeUnmount` 生命周期控制。
