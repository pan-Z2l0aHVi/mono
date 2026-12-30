# ADR-0003: Web UI 组件架构与内置无障碍回退

- **Date**: 2026-07-21
- **Status**: 已接受

## 背景

`@greypan/web-ui` 需要同时服务 React、Vue 与原生 DOM，避免为不同框架维护多套运行时组件实现，并保证基础表单关联、图标按需加载与无障碍名称的一致性。

## 决策

- **Lit + Shadow DOM 单一实现**：组件构建为带 Shadow DOM 的 Lit 自定义元素，内部样式封装在 shadow root 内，外部仅通过宿主样式、公共 API 与 slot 投影交互，不引入运行时框架 wrapper。
- **三面 API 与原生布尔语义**：元素以 DOM / JavaScript API 为事实来源，暴露 camelCase property、kebab-case attribute 与 kebab-case 自定义事件；布尔 attribute 严格遵循原生 HTML 存在/缺失语义，不做字符串 `"false"` 转换兜底。
- **框架绑定约定**：动态布尔与复杂数据统一通过 property 绑定（Vue 配合 `v-model` 支持带值控件，React 直接写 DOM property）。
- **统一事件与表单关联**：值类控件仅在用户交互时派发输入与变更事件，复合控件由 group 聚合对外派发一次；交互统一使用 Pointer Events。需参与原生表单的控件通过共享 form-association mixin 与 `ElementInternals` 接入。
- **slot-trigger ARIA 回写**：带 trigger slot 的浮层/折叠组件将展开态等 ARIA 状态回写到首个投影触发元素，不自动补齐角色；目标面板位于组件 shadow root 内时受跨根 IDREF 限制，不回写 `aria-controls`。
- **类型与清单派生**：组件类型与框架 JSX/Vue 类型从自定义元素标签声明表统一派生；包构建阶段生成并导出 `custom-elements.json`（Custom Elements Manifest）作为元数据产物。
- **独立图标包与按需加载**：图标由独立包 `@greypan/icons` 在构建期从 `@iconify-json/*` 数据包拆分为可 Tree Shaking 的模块输出，不引入图标运行时依赖，并提供可选 Vite 开发期按需改写子入口。
- **内置无障碍名称回退**：Shadow DOM 内图标控件提供集中词表的英文默认 accessible name，允许调用方通过 `aria` 前缀公开属性覆盖；库内不读取 `document.lang` 自动翻译，也不引入全局 locale provider。
- **验证分层**：公共 API 与框架类型适配由契约测试验证；焦点、键盘、pointer 与 overlay 行为由真实浏览器测试验证，不将 CSS 视觉细节纳入契约断言。

## 后果

- 单一 Lit 实现即可服务多框架并保持类型一致，同时提供标准 Custom Elements Manifest 元数据。
- 非英文页面由调用方显式提供 `aria*` 本地化覆盖；新增控件需同步声明默认名称与元素标签映射。
