# react-web-ui-demo

- `web-ui` 的 React 集成预览站；demo 行为不替代公共组件契约，改动集成或交互后须在真实浏览器验证。
- **插件顺序硬边界**：`unpluginWebComponents` 必须排在 `react()` 之前，否则自定义元素导入注入失效。
- **类型护栏**：编译期类型回归护栏位于 `src/__tests__/type-fixtures/`，由独立 [`tsconfig.type-fixtures.json`](./tsconfig.type-fixtures.json) 接入类型检查（`types: []` 与接线由 `check-policy` 强制）。
- **生成物禁手改**：`src/routeTree.gen.ts` 与 `src/generated/**` 由 Vite 插件自动生成（见 [`generated-artifacts.md`](../../docs/agents/generated-artifacts.md)）；本端仅执行 `tsx` 围栏示例，改组件 API 须同步修改 `packages/web-ui/docs/*.md`。
- **壳文案（wuchale）**：增删壳文案与译文同步见 [`build.md`](../../docs/agents/build.md#生成链路与缓存顺序)。
- **Shell 状态归属**：主题/动效/侧栏状态由 `@greypan/doc-demo-kit` 的 `createAppShellState` 拥有，通过 Zustand `useUiStore`（`src/stores/ui.ts`）统一暴露与承接视口断点订阅，`Root` 不自建并行持久化或事件过滤（断点判定留本 app，见 [ADR-0004](../../docs/adr/0004-web-ui-composition.md)）。
- **路由与加载**：仅 `/home/` 同步加载，其余路由懒加载并由 `beforeLoad` 预载文档语料（不引入第三方 KeepAlive）；页面级不用 `<Suspense>`。
