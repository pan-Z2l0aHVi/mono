---
name: greypan-ui
description: 用于 `@greypan/web-ui`（别名 `greypan/web-ui`、`greypan-ui`、`web-ui-*`）页面的 CSS 变量、框架接入、组件组合、弹窗抽屉、交互加载与样式细节。代码或需求出现这些名字时调用。
---

# greypan-ui

这套规则用于开发 `@greypan/web-ui` 界面。具体色值、尺寸和动画时长以 `packages/web-ui/src/` 源码为准。如果当前项目有更具体的规范，或者用户另有要求，按项目和用户的要求来。

## 1. 必须遵守的规则

- 只用公开的 `--wui-*` CSS 变量，不要用私有的 `--wui-internal-*` 或未定义的变量。在 `@import 'tailwindcss';` 后面用 `@import '@greypan/web-ui/classes.css' layer(components);` 引入公共样式。
- 让 Tailwind 的 `dark:` 跟着 `web-ui-theme[resolved-appearance='dark']` 切换，并用 `:where()` 保持零优先级。让 `motion-reduce:` 同时响应 `web-ui-theme[motion='reduced']` 和系统 `@media (prefers-reduced-motion: reduce)`。
- 模态 `web-ui-dialog` 和 `web-ui-drawer` 必须加 `controlled`。监听 `open-change` 时先判断 `event.target === event.currentTarget`，再更新外部状态。页面级的弹窗、抽屉和右键菜单要和 `web-ui-layout` 平级挂载，不要放进 `web-ui-layout` 的默认插槽。原生模态在浏览器 top layer，普通 `position: fixed` 盖不住，模态内提示用 `web-ui` 自带 `toast`，不要指定模态外 `container`。
- Vue 项目要在 Vite 插件里把 `web-ui-*` 配进 `isCustomElement`，动态布尔属性和数组或对象属性用 `.propName` 或 `:attr="cond || undefined"` 绑定。React 项目里 `unpluginWebComponents` 排在 `react()` 之前，驼峰 `aria*` 属性通过 `ref` 写入。
- 滚动容器或 `overflow: hidden` 容器里的 `select`、`combobox`、`multi-select`、`tooltip` 必须加 `portal`，防止浮层被裁切。在 `window` 或 `document` 上监听快捷键时，用 `event.composedPath()` 判断事件是不是来自输入框。
- 键盘 Tab 必须有可见的 `:focus-visible` 焦点框，只用 `:focus-visible` 避免鼠标点击或移动端触摸误亮焦点框；交互动画不写 `transition-all`；滚动容器边缘和单行全宽按钮卡片上的焦点框保持完整可见（无裁切、无遮挡）。
- `hover` 和 `active` 状态的 `background-color` 和 `color` 瞬时切换，不加 `transition`。
- 没有可见文字的按钮和浮层必须写 `aria-label`、`.ariaDialogLabel`、`.ariaCloseLabel` 或 `.ariaLabels`。组件内置无障碍文案只有英文回退，不读 `document.lang`，非英文页面必须显式覆盖。表达状态时加上文字或无障碍标签，不要只靠颜色区分。

## 2. 默认样式原则

下面这些原则只管弹窗、抽屉、分组面板和控件，不管主页面怎么排版。用户有明确要求，或者当前场景有更合适的做法时，可以直接覆盖。

- 背景分层和分组。页面、侧边栏、浮层、分组卡片和浮动菜单按明暗逐层区分，变量列表见 `tokens-and-elevation.md`。浮层里做分组时，用浅色小标题配单层圆角卡片，行与行之间用左右内缩的 1px `--wui-color-border` 分割线。
- 弹窗和抽屉。`Dialog` 和非 `headless` `Drawer` 默认是圆角毛玻璃浮动卡片。桌面端 `Drawer` 四周留 `--wui-drawer-inset` 边距，移动端切到 `placement="bottom"` 并加上 `draggable` 和 `fullable`。`Dialog` 默认加 `closable`，`--wui-dialog-max-height` 限制的是内容区高度，不含标题栏和底部按钮栏。危险操作单独放到最底部的独立卡片行，文字左对齐。
- 控件、字号和颜色。控件用 `--wui-radius-control` 胶囊圆角，字号用四档 `--wui-font-size-*` 变量，会变化的数字加 `tabular-nums`。卡片里面的按钮要显式写 `ghost` 或 `secondary`，因为未知的 `variant` 会退回 `glass`。`glass` 只用在最外层悬浮按钮上。悬停和按下态用 `--wui-color-state-layer-hover` 和 `--wui-color-state-layer-active`。强调色背景配 `--wui-color-on-accent` 文字，对比度低于 `3:1` 时改黑字，深色模式下 `--wui-color-on-danger` 也用黑字。静态标签用无框 `#` 或浅底，只有表达状态时才上彩色。
- 焦点样式、选中和层级。页面自写的原生控件默认在 `@layer base` 中用 `--wui-focus-ring-width` 和 `--wui-color-focus-ring` 对齐 `web-ui` 焦点环，项目有自定义焦点语言时可直接覆盖。工具栏和按钮标 `.wui-no-select`，可复制内容标 `.wui-selectable`。页面自己的 `z-index` 要低于 `--wui-layer-*`。带 `.wui-glow` 的元素保持 `overflow: visible`。组件内部响应容器宽度变化优先用 `@container`。

## 3. 不限制的范围

主页面的导航结构、列表样式、栅格排版、整体风格，以及前端框架、状态管理和滚动条方案都不限制。只要接入 `web-ui-theme`，并兼容亮暗主题和减少动效即可。

## 4. 提交前检查

1. 只用了公开 `--wui-*` 变量，没有 `--wui-internal-*`。`classes.css` 在 Tailwind 之后引入，并带了 `layer(components)`。
2. 切换亮暗主题和 `motion="reduced"` 时没有写死的颜色。强调色背景上的文字和图标对比度至少 `3:1`，深色 `danger` 按钮保留黑字。
3. 模态 `dialog` 和 `drawer` 都加了 `controlled` 且和 `web-ui-layout` 平级，模态内提示用自带 `toast`。`open-change` 和 Enter 提交都判断了 `event.target === event.currentTarget`，Enter 提交还判断了 `event.isComposing`。全局快捷键走了 `event.composedPath()`。
4. 滚动或裁切容器里的浮层都开了 `portal`。`.wui-glow` 宿主保持 `overflow: visible`。页面局部 `z-index` 低于 `--wui-layer-*`。焦点框没有被容器裁切或被相邻元素/粘性栏遮挡。
5. 纯图标按钮、浮层和非英文页面的内置控件都有本地化 `aria-label` 或 `.ariaLabels`。状态不只靠颜色。可复制内容标了 `.wui-selectable`。没有把示例业务词带进代码。
6. 按本次改动的范围，核对过下面对应的参考文档。

## 按需查阅的参考文档

- 配置 Tailwind v4 `global.css`（含 `@layer base` 焦点环对齐）、查 `--wui-*` 变量用途、背景分层顺序或 `.wui-glass` / `.wui-glow` / `.wui-no-select` 工具类时，读 [`references/tokens-and-elevation.md`](./references/tokens-and-elevation.md)。
- 接入 Vite（`unpluginWebComponents` 顺序、`@greypan/icons` 子路径导入与 `@greypan/icons/vite` `iconsDevPlugin` / `withoutIconOptimizeDeps`）、Vue 3 动态布尔与 `shouldSetAsProp`、React 19+ `aria*` ref 与事件、`<web-ui-theme>` ShadowRoot 内挂载第三方库（如 CodeMirror 6），或 `web-ui-layout[mobile]` 与 `portal` 作用域时，读 [`references/framework-integration.md`](./references/framework-integration.md)。
- 写输入框前后缀按钮、隐藏焦点框时补 `--wui-color-caret`、`button-group`、`tooltip`、`badge` 配图标按钮、展开式搜索框、`select[icon]`、`dropdown`、`popover` 触发器，或 `collapse`、`segmented`、`editable-text` 组合时，读 [`references/component-composition.md`](./references/component-composition.md)。
- 写受控 `Dialog`、`Drawer`（含 `slot="header"`、危险行防焦点框裁切、模态内 `toast`）、分组卡片、移动端底部抽屉、`ContextMenu`，或处理退场保活（防关闭瞬间跳变）、焦点框覆盖、动画防闪、裁切与遮挡时，读 [`references/overlay-recipes.md`](./references/overlay-recipes.md)。
- 调整嵌套圆角、四边留白、滚动边缘对齐、标题对齐、防高度跳动、按钮变体选择、展开态样式、`web-ui-svg-draw-lines` 或鼠标指针样式时，读 [`references/layout-and-polish.md`](./references/layout-and-polish.md)。
- 处理缓存回显、分区渐进加载、`loading` 防闪烁与防重入、乐观更新、撤回 `toast` 与确认弹窗分流、就地编辑边界或图像按需引用时，读 [`references/interaction-patterns.md`](./references/interaction-patterns.md)。
