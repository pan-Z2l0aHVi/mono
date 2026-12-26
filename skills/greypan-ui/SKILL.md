---
name: greypan-ui
description: 仅当项目引用 `@greypan/web-ui` 或用户明确提及 `@greypan/web-ui` / `greypan-ui` 时调用：提供极简技术契约、浮层与分组容器的默认审美基线及按需参考，在保持风格一致的前提下保留主页面布局与创意自由。
---

# greypan-ui

本 skill 只服务于使用 `@greypan/web-ui` 的界面：**提高审美下限，不降低模型能力上限**。表达设计原则、令牌角色与易踩契约，具体色值与尺度以 `packages/web-ui/src/` 源码为唯一权威源；与项目自身更具体的规范或用户显式指令冲突时，以项目与用户为准。

核心词汇：`Elevated Grouped`（逐级抬升分层）、`inset hairline`（内缩发丝线）、`state layer`（中性叠加交互态）、`controlled`（宿主唯一真相源）、`focus-ring budget`（焦点环留白预算）。

## 1. 硬性契约（仅保留会破坏渲染/契约/无障碍的不变量）

- **MUST** 仅引用 `@greypan/web-ui` 公开的 `--wui-*` 令牌，**MUST NOT** 引用私有 `--wui-internal-*` 或未定义令牌；将 `@greypan/web-ui/classes.css` 以 `@import '@greypan/web-ui/classes.css' layer(components);` 引入且位于 `@import 'tailwindcss';` 之后。
- **MUST** 让 Tailwind `dark:` 跟随 `web-ui-theme[resolved-appearance='dark']`（用 `:where()` 保持零特异性），让 `motion-reduce:` 同时响应 `web-ui-theme[motion='reduced']` 与 `@media (prefers-reduced-motion: reduce)`。
- **MUST** 为模态 `web-ui-dialog` / `web-ui-drawer` 声明 `controlled`，仅在 `event.target === event.currentTarget` 时响应 `open-change` 回写宿主状态；应用壳级浮层挂在 `web-ui-layout` 同级，避免落入未命名 `slot` 子树而不可见或随窄屏侧栏隐藏。
- **MUST** 在 Vue 模板中对特殊布尔/多词/非字符串属性（如 `noEscapeClose`、`draggable`、数组 `value`、对象 `ariaLabels`）使用 `.propName` 或 `:attr="cond || undefined"`；裁剪/滚动容器内的锚定浮层（`select` / `combobox` / `multi-select` / `tooltip`）开启 `portal`；`window`/`document` 级编辑态快捷键判据走 `event.composedPath()`。
- **MUST** 为无可见文本的控件与浮层提供 `aria-label` / `.ariaDialogLabel` / `.ariaCloseLabel` / `.ariaLabels`；状态指示配合文案或语义标注，不单独依赖颜色。

## 2. 默认审美基线（DEFAULT / PREFER）

> 优先遵循以下原则；**除非用户需求明确要求或具体场景有更优解**。视觉语法仅约束**浮层、分组面板与控件级容器**，不包含主页面宏观骨架。

- **浮层卡片几何**：默认让 `web-ui-dialog` 与非 `headless` `web-ui-drawer` 采用圆角毛玻璃浮动卡片（消费 `--wui-radius-overlay` 与 `--wui-color-surface-overlay`），桌面 `Drawer` 四周留边（`--wui-drawer-inset`）呈现悬浮感；锚定菜单使用 `--wui-radius-menu` 与 `--wui-color-surface-menu`；除非用户需求明确要求贴边直角或无边框面板。
- **Elevated Grouped 海拔分层**：默认保持明暗同构的层次秩序——由底到顶依次为页面底布（`--wui-color-page`）< 侧栏表面（`--wui-color-surface-sidebar`）< 浮层底色（`--wui-color-surface-overlay`）< 浮层内分组卡片（`--wui-color-surface` / `--wui-color-surface-raised`）与锚定菜单（`--wui-color-surface-menu`）；深色靠明度逐级抬升，浅色以实底卡片压在微灰半透明浮层上形成分组；除非用户需求明确要求扁平单层或独立材质。
- **分组卡片语法（浮层 / 设置 / 详情面板内）**：默认在分组卡片上方放轻量分区标题（`--wui-font-size-caption`、`--wui-color-text-secondary`，视觉上贴近所属卡片而非上一组）；卡片以 `--wui-color-surface` 承托、圆角明显大于内部控件且小于外层浮层，行高保持舒适触控与阅读尺度，行间用不贴边的 `inset hairline`（`--wui-color-border`）分隔且首行无顶线；除非用户需求明确要求表格化、无卡片或平铺表单。
- **高频动作与危险操作**：默认将浮层/抽屉底部的破坏性操作独立成一张分组卡片行（左对齐、危险语义色，与常规设置拉出距离）；详情类抽屉顶部的少量高频动作可用等宽圆角卡片按钮网格（图标 + 短文案、强调色前景）；除非用户需求明确要求并入主操作栏或改为行内确认。
- **Dialog chrome 与按钮编排**：默认启用 `closable` 复用内置关闭按钮，将 `--wui-dialog-max-height` 视为**内容区**上限而非整卡高度；二元确认弹窗默认底部横排等宽双按钮（次操作在左、主/危险在右），表单/单列确认默认竖排满宽（主操作在上、取消在下）；除非用户需求明确要求自定义 footer 编排。
- **控件、排版与同心关系**：默认交互控件采用胶囊圆角（`--wui-radius-control`），排版沿用 `caption` / `readout` / 正文基准 / `title` 四档角色令牌，动态数值、时间、容量与计数开启 `tabular-nums` 等宽数字；自绘毛玻璃表面复用 `.wui-glass` 并同步 `--wui-glass-corner-radius`；同心嵌套遵循 `外圆角 = 内圆角 + 间距`；除非用户需求明确要求高密度数据表或独立排版比例。
- **状态层、前景与标签**：默认 hover/active 用中性 `state layer`（`--wui-color-state-layer-hover` / `--wui-color-state-layer-active`）；强调色填充表面默认配白色前景（`--wui-color-on-accent`），合成对比度低于 `3:1` 时改黑（保留 `--wui-color-on-danger` 深色模式黑字例外）；静态标签默认保持无框 `#` 或低饱和浅底胶囊，仅在选中、包含、排除等语义态着色；除非用户需求明确要求高饱和徽章或反色方案。
- **焦点环、过渡与选中**：默认自绘原生交互元素对齐 `--wui-focus-ring-width` 与 `--wui-color-focus-ring`（存在非分层 `:focus-visible` 时通过专用 `data-*` 加入同层豁免）；交互过渡使用定向属性避免 `transition-all` 引发焦点环闪烁；滚动裁剪容器边缘为控件留足 `focus-ring budget`（覆盖 `outline-offset` + 焦点环宽度）；纯 chrome 标 `.wui-no-select`，可复制内容标 `.wui-selectable`；除非项目另有交互规范。
- **层级、动效与窄屏浮层**：默认应用内容层局部 `z-index` 保持低于布局层令牌（`--wui-layer-*`），`.wui-glow` 宿主保持 `overflow: visible` 以免裁切羽化边缘；组件内部自适应优先使用 Container Query（`@container`）；侧边详情/筛选类 `Drawer` 在窄屏端默认切 `placement="bottom"`（配 `draggable`、`fullable` 与贴边留白归零），由宿主 `mobile` 状态驱动样式；除非用户需求明确要求固定侧出或整页视图。

## 3. 明确不限制的自由区

- **主页面宏观布局与信息架构**：不规定任何固定导航、筛选栏、列表行或栅格列数；工作台、仪表盘、编辑画布、瀑布流、落地页、对话视图均由需求决定。
- **内容表达与品牌调性**：图表、画布、空状态插画、媒体构图、文案语气、主题预设与辅助色板自由发挥（接入 `web-ui-theme` 并兼容亮/暗与减少动效即可）。
- **工程与状态架构**：不绑定 Vue / React / Vanilla、状态管理、路由、表单、虚拟列表或滚动条库。

## 4. 交付前轻量验收清单

1. 仅使用公开 `--wui-*` 令牌且无 `--wui-internal-*`；`classes.css` 位于 Tailwind 之后并声明 `layer(components)`。
2. 亮/暗/系统外观（`resolved-appearance='dark'`）及 `motion="reduced"` 下层次与对比度清晰，无遗漏硬编码色值。
3. 模态 `dialog` / `drawer` 已 `controlled` 且挂于 `web-ui-layout` 同级；内部浮层控件已开 `portal`；滚动区焦点环无裁切。
4. 无文本控件具备 `aria-label` / `.ariaLabels`；状态不只靠颜色；可复制内容标 `.wui-selectable`。
5. 未把浮层分组语法强套成僵化主页面骨架，且未混入样本业务命名或文案。

## 按需参考

- 查阅令牌角色索引、`Elevated Grouped` 层级关系或 Tailwind v4 `global.css` 接线模板时，读取 [`references/tokens-and-elevation.md`](./references/tokens-and-elevation.md)。
- 构建 `Dialog` / `Drawer` / 分组卡片 / 窄屏 Bottom Sheet / `ContextMenu`，或确认 Vue/React 属性绑定与焦点环豁免写法时，读取 [`references/overlay-recipes.md`](./references/overlay-recipes.md)。
