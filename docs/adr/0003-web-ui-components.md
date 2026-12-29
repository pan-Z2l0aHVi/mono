# ADR-0003: Web UI 组件架构与内置无障碍回退

- **Date**: 2026-07-21
- **Status**: 已接受

## 1. 技术选型：Lit + Shadow DOM

`@greypan/web-ui` 将组件构建为**带有 Shadow DOM 的 Lit 自定义元素**。组件内部样式位于 shadow root，`:host` 定义宿主样式；外部 CSS 可作用于宿主，但不能直接选择 shadow root 内部节点。单一 custom element 实现可供不同框架使用。

## 2. 公共 API 约定

### 2.1 三面 API

`web-ui-*` 元素暴露三面 API，以 **DOM / JavaScript API 为事实来源**：

- **Property** 使用 camelCase：`open`、`sidebarCollapsed`、`noScrollLock`
- **Attribute** 使用 kebab-case：`open`、`sidebar-collapsed`、`no-scroll-lock`
- **Event** 使用 kebab-case：`open-change`、`sidebar-collapsed-change`

### 2.2 布尔 Attribute 原生语义

组件**不引入** attribute 字符串解析兜底（如 `"false"` → `false` 的 converter）。布尔 attribute 始终遵循原生 HTML 语义：不存在 → `false`，存在（含空字符串）→ `true`。框架层必须用 Property 表达 `false`。

### 2.3 框架调用方绑定约束

- **Vue**：动态布尔必须绑定 **Property**（camelCase 属性名 `:sidebarCollapsed="x"`）。带值控件支持 `v-model`。
- **React**：React 19 对 custom element props 直接写 DOM property，使用 camelCase props。复杂数据一律绑定为 property。

### 2.4 统一事件模型

| 组件类型 | 事件               | 说明                                                          |
| -------- | ------------------ | ------------------------------------------------------------- |
| 值类控件 | `input` + `change` | 用户交互触发；直接设属性不派发                                |
| 开闭组件 | `open-change`      | `CustomEvent<{ open: boolean }>`                              |
| 关闭完成 | `closed`           | `CustomEvent<void>`，仅 dialog；视觉退场与 top layer 退出之后 |
| 通知     | `toast-close`      | `CustomEvent<{ id; reason }>`                                 |

- 统一使用 Pointer Events：`pointerenter` / `pointerleave` / `pointerdown`，拖拽场景使用 `setPointerCapture`。
- 复合控件中 group 管理的子项事件以 `bubbles: false, composed: false` 派发；group 只派发一次自己的 `input` 再 `change`。

### 2.5 原生表单关联

需要参与原生表单的组件通过共享 form-association mixin 和 `ElementInternals` 接入表单。

### 2.6 slot-trigger ARIA 回写

slot-trigger 组件（popover、dropdown、collapse）把 `aria-expanded` / `aria-controls` / `aria-haspopup` 回写到 trigger slot 的首个 assigned element；组件不做 `role="button"` 补齐。collapse 例外地不回写 `aria-controls`（目标 track 在其自身 shadow root 内，跨 shadow root 的 IDREF 无法解析），展开关系只由 `aria-expanded` 表达。context-menu 使用虚拟锚点、没有 trigger slot，不承担这组回写。

## 3. 框架类型适配

- **`WebUiElementMap` 单一权威来源**：组件 barrel 从各组件 `declare global { interface HTMLElementTagNameMap }` 派生并导出，React/Vue 的 `WebUiComponents` 通过 mapped type 自动生成。
- **事件分层**：组件 `$events` 只声明事件本体，宿主 target 注入由 `WithHost` 统一收窄；kebab-case 自定义事件在 React 中仅生成精确的 `onopen-change` 等绑定。
- **Vue 适配与版本基线**：每个 `LitVueWrapper` 局部合并 `HTMLAttributes` 并排除与 emit 重名的 handler，使用 Vue 3.5 element 类型参数声明 host；`@types/react` peer `>=19`，`vue` peer `>=3.5`。

## 4. Icon 系统

独立包 `@greypan/icons`（`packages/icons`）在构建期全量读取 `devDependencies` 中的 `@iconify-json/*` 数据包，直接输出按集拆分的 `dist/sets/<set>.{js,d.ts}` 与根入口 `dist/index.{js,d.ts}`（产物不入库 Git，带完整类型并支持按单图标 Tree Shaking），不引入 `iconify-icon` 运行时依赖；`@greypan/web-ui` 通过常规依赖消费该包。此外，`@greypan/icons` 提供可选零运行时依赖子入口 `@greypan/icons/vite`（`iconsDevPlugin`、`withoutIconOptimizeDeps`，`peerDependencies.vite >= 6.0.0`，仅 `serve` 生效），在 Vite 开发期将静态命名导入改写为单图标虚拟模块并返回空 sourcemap。

## 5. 契约验证

公共 API 和框架适配由契约测试验证；依赖真实浏览器的焦点、键盘、pointer 与 overlay 行为使用浏览器测试。slot 投影属公开契约；CSS 实现细节与静态视觉样式不进契约 spec 断言。

## 6. 内置 Accessible Name

`web-ui` 为 Shadow DOM 内部图标控件提供集中词表的英文 accessible name 回退；调用方通过 `aria` 前缀的公开 prop 覆盖（单个名称用 string attribute，成组名称用对象 property）。组件库不根据 `document.lang` 自动翻译，也不引入全局 locale provider。

## 后果

- 单一 Lit 实现服务所有框架，不引入运行时 wrapper、Custom Elements Manifest 或 codegen。
- 非英文页面由调用方提供 `aria*` 本地化覆盖；新增控件须声明默认名称、覆盖方式与 `HTMLElementTagNameMap`。
