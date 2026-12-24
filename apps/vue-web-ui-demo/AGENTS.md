# vue-web-ui-demo

- `web-ui` 的 Vue 集成预览站；demo 行为不替代公共组件契约，改动集成或交互后须在真实浏览器验证。
- **事件类型与类型护栏**：优先使用推导的 `$event.target`/`currentTarget`；命名 handler 使用 `WebUiEvent<WebUiXxx, 'event'>`，不手写 host 类型。编译期类型回归护栏位于 `src/__tests__/type-fixtures/`，由独立 [`tsconfig.type-fixtures.json`](./tsconfig.type-fixtures.json) 接入 `vue-tsc --build`（`types: []` 与接线由 `check-policy` 强制）；[`turbo.json`](./turbo.json) 的 `build.inputs` 刻意不配 `!**/__tests__/**`（改用 `*.spec.*`/`*.test.*` 与 `!**/__tests__/fixtures/**` 排除），以确保护栏进入构建缓存键，由 `vue-web-ui-demo-turbo-inputs` policy 守卫。
- **生成物禁手改**：`typed-router.d.ts`、`auto-imports.d.ts` 与 `src/generated/**` 由 Vite 插件自动生成（见 [`generated-artifacts.md`](../../docs/agents/generated-artifacts.md)）；本端仅执行 `vue` 围栏示例，wuchale 提取必须排除 `src/generated/**`（增删壳文案与译文同步见 [`build.md`](../../docs/agents/build.md#生成链路与缓存顺序)）。
- **Shell 状态归属**：主题/动效/侧栏状态由 `@greypan/doc-demo-kit` 的 `createAppShellState` 拥有，通过 Pinia `useUiStore`（`src/stores/ui.ts`）统一暴露与承接视口断点订阅，不自建并行持久化或事件过滤（断点判定留本 app，见 [ADR-0004](../../docs/adr/0004-web-ui-composition.md)）。
- **路由与预取**：路由进度与预取收口在 `afterEach`/`onError`（不放 `beforeResolve`）并忽略 `cancelled`/`duplicated`；失败 toast 文案留在 `src/app/components/route-progress-bar/index.vue` 供 wuchale 抽取；页面级不用 `<Suspense>`。
