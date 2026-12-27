---
name: greypan-ui
description: 只要项目引入、依赖或在代码、模板、需求中出现 `@greypan/web-ui` 及其别名（`greypan/web-ui`、`greypan-ui`、`web-ui`、`web-ui-*` 自定义元素）即调用；用于选用或调整 Greypan UI 的组件、浮层、分组卡片、主题令牌与视觉基线，在保持风格一致的前提下保留主页面布局与创意自由。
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
- **同心圆角**：相邻嵌套表面遵循 `外圆角 = 内圆角 + 间距`，间距取两表面之间的视觉间隙而非机械套盒模型；圆角从内向外逐层推导，独立控件按自身角色消费 `--wui-radius-*`，不为每层单独拍定。
- **视觉留白与滚动视口**：浮层内分组卡片四边保持同一视觉留白；独立容器的分区标题顶部与左侧按字形实际可见范围（大写字母顶边、中文字形顶边等）对齐，而非机械比较 CSS padding——文字行框自带半行距与上下字形留白，不可用 `line-height: 1` 硬压（会挤压 `g` / `y` / `p` 等降部使其溢出）。滚动内容的首尾与左右沿用同一留白基准，滚动视口裁剪边缘与卡片左右对齐，末项 margin 与滚动 padding 不叠加出多余底部空白。
- **容器几何稳定**：同一区域切换 segmented、分页、筛选或加载态时，外框宽高与标题行位置保持锚定，内容变化由内部滚动或弹性内容轨吸收，用户不必重新定位点击目标；异步替换保留上一份已呈现内容或等价占位直到新内容就绪，避免先清空再填充造成闪烁与高度塌缩。几何由布局约束与既有尺寸预算导出，不用定时器补偿或用无依据的固定像素硬撑；需要内部滚动的容器必须有明确尺寸约束（由剩余空间、容器上限或设计令牌推导），有约束不等于写死数值。
- **高频动作与危险操作**：默认将浮层/抽屉底部的破坏性操作独立成一张分组卡片行（左对齐、危险语义色，与常规设置拉出距离）；详情类抽屉顶部的少量高频动作可用等宽圆角卡片按钮网格（图标 + 短文案、强调色前景）；除非用户需求明确要求并入主操作栏或改为行内确认。
- **表面嵌套与按钮变体**：保持 `Elevated Grouped` 的单层分组，避免卡片套卡片、边框套边框；分组卡片内部的行内动作与轻量可交互文字、图标优先使用 `ghost`（透明底，仅交互时出现 state layer），需要轻量实底时用无边框的 `secondary`，`glass` 留给直接浮在页面或浮层表面上的最外层容器与悬浮控件，不在卡片内再叠 glass。
- **可点击反馈**：所有可点击界面元素在支持悬停的设备上有 hover 反馈、按下时有 active 反馈，通常随底色层级使用公共 state layer 或 surface hover/active 令牌在浅色下加深、深色下提亮；禁用态不呈现可点击反馈，静态展示容器不做出可点击外观。
- **Dialog chrome 与按钮编排**：默认启用 `closable` 复用内置关闭按钮，将 `--wui-dialog-max-height` 视为**内容区**上限而非整卡高度；存在分页或分段切换时各页共用同一外框与内容区高度预算，切换不改变外框几何；二元确认弹窗默认底部横排等宽双按钮（次操作在左、主/危险在右），表单/单列确认默认竖排满宽（主操作在上、取消在下）；除非用户需求明确要求自定义 footer 编排。
- **分组标题行动作与文案**：从属于某一分组的编辑、更换等次级动作统一放在该分组标题行右侧，以轻量文本按钮呈现且不重复加前缀图标，同语义动作跨分组保持同一位置与样式；受宽度约束的动作文案收敛为动词加对象的最短自然表达，各语言独立本地化而非逐字直译。
- **展开态与状态提示**：`aria-expanded` 表达展开方向而非选中态；筛选、折叠类触发按钮展开时应保持其默认表面，不为展开态额外套激活底色或强调色，也不屏蔽默认的 hover/active 反馈。组件默认将 `aria-expanded` 仅作语义属性，应用层直接复用默认变体，不通过变量覆盖伪造展开态表面。面板内的生效状态由内容呈现，仅在折叠态用轻量圆点徽标提示，避免强调色图标与 badge 重复编码，且状态变化不改变控件尺寸。
- **控件、排版与表面**：默认交互控件采用胶囊圆角（`--wui-radius-control`），排版沿用 `caption` / `readout` / 正文基准 / `title` 四档角色令牌，动态数值、时间、容量与计数开启 `tabular-nums` 等宽数字；自绘毛玻璃表面复用 `.wui-glass` 并同步 `--wui-glass-corner-radius`；除非用户需求明确要求高密度数据表或独立排版比例。
- **状态层、前景与标签**：默认 hover/active 用中性 `state layer`（`--wui-color-state-layer-hover` / `--wui-color-state-layer-active`）；强调色填充表面默认配白色前景（`--wui-color-on-accent`），合成对比度低于 `3:1` 时改黑（保留 `--wui-color-on-danger` 深色模式黑字例外）；静态标签默认保持无框 `#` 或低饱和浅底胶囊，仅在选中、包含、排除等语义态着色；除非用户需求明确要求高饱和徽章或反色方案。
- **焦点环、过渡与选中**：默认自绘原生交互元素对齐 `--wui-focus-ring-width` 与 `--wui-color-focus-ring`（存在非分层 `:focus-visible` 时通过专用 `data-*` 加入同层豁免）；交互过渡使用定向属性避免 `transition-all` 引发焦点环闪烁；滚动裁剪容器边缘为控件留足 `focus-ring budget`（覆盖 `outline-offset` + 焦点环宽度）；纯 chrome 标 `.wui-no-select`，可复制内容标 `.wui-selectable`；除非项目另有交互规范。
- **图标与可交互语义**：同组图标保持一致的描边粗细与视觉体量；接入 `web-ui-svg-draw-lines` 的图标优先由独立几何图元组合（`path` / `rect` / `circle` / `line` / `polyline` / `polygon` / `ellipse`），避免单条多子路径的闭合 `path` 被补画回起点而跨图形连线；所有页面跳转、链接与导航触发元素显式呈现 pointer 光标，`web-ui-button` 承担链接语义时通过公开变量声明 `--wui-button-cursor: pointer`，不假设原生按钮自带手型。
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
6. 浮层内分组卡片四边视觉留白一致；独立容器标题按字形视觉对齐；滚动首尾与左右对齐且无叠加空白。
7. 分页、分段、状态切换与异步替换期间容器几何稳定、无闪烁塌缩；展开态未误用激活底色；图标描边与画线动画兼容；导航与跳转元素呈现 pointer。
8. 可点击元素具备可见 hover/active 反馈；卡片不嵌套卡片或边框，卡片内部优先 `ghost` / `secondary`，`glass` 仅用于最外层表面；滚动容器有明确尺寸约束且不依赖定时器补布局。

## 按需参考

- 查阅令牌角色索引、`Elevated Grouped` 层级关系或 Tailwind v4 `global.css` 接线模板时，读取 [`references/tokens-and-elevation.md`](./references/tokens-and-elevation.md)。
- 构建 `Dialog` / `Drawer` / 分组卡片 / 窄屏 Bottom Sheet / `ContextMenu`，或处理浮层内视觉留白、光学对齐、容器防跳变、异步内容切换、展开态与图标画线细节，以及确认 Vue/React 属性绑定与焦点环豁免写法时，读取 [`references/overlay-recipes.md`](./references/overlay-recipes.md)。
