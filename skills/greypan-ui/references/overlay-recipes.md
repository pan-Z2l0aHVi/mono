# 浮层、分组卡片范例与框架绑定说明

> 所有示例仅演示**容器结构、受控契约与分层关系**，文案、尺寸与间距按实际内容密度和同心圆角关系调整，不视为固定像素模板。

## 1. 受控 `Dialog`

### 1.1 确认弹窗（底部横排等宽双按钮）

```vue
<script setup lang="ts">
import type { WebUiDialog, WebUiEvent } from '@greypan/web-ui'

const props = defineProps<{ open: boolean; busy: boolean; danger?: boolean }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget || event.detail.open || props.busy) return
  emit('cancel')
}
</script>

<template>
  <web-ui-dialog
    :open="open"
    controlled
    no-backdrop-close
    .noEscapeClose="busy"
    @open-change="handleOpenChange"
  >
    <div slot="header" class="min-w-0 wrap-anywhere">确认标题</div>
    <p class="m-0 text-sm text-(--wui-color-text-secondary)">说明文案</p>
    <div slot="footer" class="flex gap-3">
      <web-ui-button full variant="secondary" :disabled="busy" @click="emit('cancel')">取消</web-ui-button>
      <web-ui-button full :variant="danger ? 'danger' : 'primary'" :loading="busy" @click="emit('confirm')">
        确认操作
      </web-ui-button>
    </div>
  </web-ui-dialog>
</template>
```

### 1.2 表单 / 设置弹窗（`closable` + 竖排 footer + 内容区上限）

- `--wui-dialog-max-height` 作用于**内容区**（不含 `header`、`footer` 与卡片垂直留白）；需要限制整卡高度时，先扣除当前 chrome 占用再赋值。
- 表单或单列确认场景通常将满宽主操作置于上方、取消置于下方。
- 弹窗内的 `web-ui-select` / `web-ui-combobox` / `web-ui-multi-select` / `web-ui-tooltip` 开启 `portal`，避免被滚动裁剪。

## 2. 受控 `Drawer` + 分组卡片 + 窄屏 Bottom Sheet

```vue
<script setup lang="ts">
import type { WebUiDrawer, WebUiEvent } from '@greypan/web-ui'
import { computed } from 'vue'

const props = defineProps<{ open: boolean; mobile: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const captionClass = 'mx-3 mt-4 mb-1.5 text-xs text-(--wui-color-text-secondary) first:mt-1'
// 分组卡片圆角保持小于外层浮层圆角（--wui-radius-overlay）、大于内部控件圆角，随容器留白同心调整
const groupClass = 'mb-3 overflow-hidden rounded-2xl bg-(--wui-color-surface)'
const rowClass =
  "relative flex items-center justify-between gap-4 px-4 py-2.5 not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--wui-color-border)"

function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
}
</script>

<template>
  <web-ui-drawer
    page-shift
    controlled
    fullable
    :open="open"
    :placement="placement"
    :draggable="mobile || undefined"
    .ariaDialogLabel="'面板标题'"
    class="[--wui-drawer-content-padding-top:0px]"
    :class="mobile ? '[--wui-drawer-inset:0px]' : undefined"
    @open-change="handleOpenChange"
  >
    <div slot="header" class="min-w-0 truncate text-[length:var(--wui-font-size-title)] font-semibold">
      面板标题
    </div>

    <!-- 可选：顶部等宽快捷动作卡片网格 -->
    <div class="mb-3 grid grid-cols-3 gap-2.5">
      <button
        type="button"
        class="grid w-full content-center justify-items-center gap-1 rounded-2xl border-0 bg-(--wui-color-surface) py-3 text-(--wui-color-accent) transition-[background-color] duration-(--wui-duration-press) hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)"
      >
        <span class="text-sm">动作 A</span>
      </button>
    </div>

    <!-- 分组卡片：轻量分区标题 + 卡片表面 + inset hairline -->
    <p :class="captionClass">分组标题</p>
    <div :class="groupClass">
      <div :class="rowClass">
        <span class="text-sm text-(--wui-color-text)">选项名称</span>
        <web-ui-switch aria-label="选项名称" />
      </div>
      <div :class="rowClass">
        <span class="text-sm text-(--wui-color-text)">字段名称</span>
        <span class="text-xs tabular-nums text-(--wui-color-text-secondary)">128 KB</span>
      </div>
    </div>

    <!-- 危险操作：独立成一张分组卡片行，左对齐 -->
    <div :class="groupClass">
      <button
        type="button"
        class="w-full rounded-2xl border-0 bg-transparent px-4 py-2.5 text-left text-(--wui-color-danger) transition-[background-color] duration-(--wui-duration-press) hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)"
      >
        破坏性操作
      </button>
    </div>
  </web-ui-drawer>
</template>
```

> 关键说明：
> - 应用壳级 `Dialog` / `Drawer` 放在 `web-ui-layout` 的**同级节点**，不要放进未具名 `slot` 的 `web-ui-layout` light DOM 子树。正因如此，同级浮层的窄屏样式应由宿主 `mobile` 状态直接切换（如上方 `:class`），不要依赖仅匹配 `web-ui-layout[mobile]` 后代的 `mobile:` 变体。
> - 窄屏底部抽屉的高度（`--wui-drawer-height`）按内容密度设定，通常在上方保留可见背景上下文以传达层次关系。

## 3. `ContextMenu` 锚定浮层

- 右键/命令式打开使用组件实例方法 `openAt(clientX, clientY)`，内部菜单项配合 `web-ui-dropdown-item` 与 `web-ui-dropdown-divider`；危险菜单项放在末组并用分割线隔开，前景使用 `--wui-color-danger`。
- 浮层面板默认继承 `--wui-radius-menu` 与 `--wui-color-surface-menu`，无需手写外框圆角或阴影。

## 4. Vue 与 React 绑定差异速查

### Vue 3
- **自定义元素声明**：Vite Vue 插件中配置 `isCustomElement: tag => tag.startsWith('web-ui-') || tag.startsWith('WebUi')`。
- **布尔与多词属性**：动态布尔绑定优先走 `.propName`（如 `.noEscapeClose="busy"`）或 `:attr="cond || undefined"`（如 `:draggable="mobile || undefined"`），避免 `false` 被序列化或被 Vue `shouldSetAsProp` 跳过。
- **非字符串属性**：数组/对象（如 `value`、`ariaLabels`）用 `.value="..."` / `.ariaLabels="..."`。
- **跨 Shadow DOM 快捷键**：在 `window` / `document` 上判断事件是否来自可编辑控件时，遍历 `event.composedPath()`（不要只看被 retarget 后的 `event.target`）。

### React 19+
- **CSS 变量类型**：`@greypan/web-ui` 导出的 `WebUiCSSProperties` 允许在 `style` 对象中直接传 `--wui-*` 键，例如：
  ```tsx
  <web-ui-dialog
    open={open}
    controlled
    no-backdrop-close
    noEscapeClose={busy}
    style={{ '--wui-dialog-max-height': '70vh' }}
    onopen-change={e => {
      if (e.target === e.currentTarget && !e.detail.open && !busy) onCancel()
    }}
  />
  ```
- **事件语义**：标准 DOM 事件（`input` / `change` / `focus` / `blur`）用 camelCase handler；kebab-case 自定义事件（如 `open-change`）用精确的 `on<event>` 绑定（如 `onopen-change`）。

## 5. 焦点环豁免与过渡防闪

- 若 `global.css` 存在非分层通用 `:focus-visible` 规则（权重高于 Tailwind `@layer utilities`），需要自绘焦点态的元素通过专用 `data-*` 属性在同层后面重写 `outline: none`，避免假设 `focus-visible:outline-none` 会生效。
- 交互控件使用定向属性过渡（如 `transition-[background-color,color,opacity]`），避免 `transition-all`——`outline-color` 初始为 `currentcolor`，全属性过渡会让键盘 Tab 焦点环产生闪烁。
- 滚动容器内的首行/末行控件留足 `focus-ring budget`（内边距 ≥ `outline-offset` + `--wui-focus-ring-width`），防止焦点环被裁剪。

## 6. 布局稳定性、光学对齐与交互细节

### 6.1 圆角与视觉留白

- **同心圆角逐层推导**：嵌套表面满足 `外圆角 = 内圆角 + 间距`，间距取相邻表面的视觉间隙（含描边、发丝线按视觉等效计入），由最内层控件向外推导到分组卡片与浮层；独立控件不属于同心嵌套，可按角色直接消费圆角令牌。
- **四边视觉留白一致**：浮层内分组卡片到浮层内边缘的上、下、左、右视觉间距相等；不要只让外层 padding 相等却让内部滚动容器、卡片 margin 或滚动条占位吃掉某一侧间距。
- **滚动视口与卡片边缘对齐**：滚动视口的裁剪边沿用卡片同一留白基准——滚动在顶部时，视口可见底缘到浮层内边缘的距离与卡片左右留白一致；滚动到底时，最后一张卡片底边到浮层内边缘的距离同样与左右一致。统一由一个 inset 驱动视口与内容，末项 margin、滚动容器 padding 与内容 wrapper 底部 padding 不叠加出额外空白。
- **标题光学对齐**：独立容器的分区标题到顶部与到左侧的视觉间距按字形实际可见范围（大写字母顶边或中文字形顶边）判断，而不是仅比较 CSS padding 数值；文字行框包含半行距（half-leading）与上下字形留白，保持舒适行高，不通过 `line-height: 1` 硬压几何相等，以免 `g` / `y` / `p` / `q` 等降部溢出或裁切；用容器间距或光学偏移补齐视觉差。

### 6.2 容器几何稳定与内容切换

- **外框锚定**：同一区域切换分页、segmented、筛选面板或加载/空态时，外框宽高与标题位置保持稳定，变化由内部滚动区或弹性内容轨吸收，避免用户准备点击的控件位移。用布局约束、既有高度预算（如 `--wui-dialog-max-height` 约束内容区并让内容容器占满）或网格叠放稳定几何，不用定时器补偿跳变，也不用无依据的固定像素硬撑。需要内部滚动的容器必须有明确尺寸约束（由 flex/grid 剩余空间、外层高度预算或设计令牌推导），这是产生滚动行为的必要条件，与“写死数值”不同。
- **异步替换不闪空**：打开已有内容后切换分类、标签或数据源时，保留上一份已呈现内容或等价占位直到新内容就绪，再一次性替换；避免先清空列表再填充造成高度塌缩、闪烁和滚动位置跳变。
- **状态指示零尺寸变化**：给触发按钮加筛选/激活提示时，优先使用固定占位的圆点或内嵌指示，不因计数位数增加或展开/折叠改变按钮与标题行几何。

### 6.3 动作编排、展开态与图标

- **分区标题行右侧动作**：编辑、更换来源等从属于当前分组的次级动作放在分区标题行右侧，使用轻量 ghost 文本按钮并与相邻分组同类动作保持同一位置与样式；不重复添加前缀图标。紧凑空间下的动作文案用动词加对象的最短自然表达，各语言按语境本地化（例如英文采用动词短语而非逐字直译）。
- **展开态不是选中态**：筛选、折叠类触发展开时保持默认表面与前景，不额外套激活/选中底色，也不给图标套强调色；`aria-expanded` 只表达展开语义，不应改变静息表面或屏蔽 hover/active 加深反馈，应用层直接复用组件默认变体而不覆盖状态变量。面板展开后由内容自身呈现状态，仅折叠时用圆点徽标提示已生效筛选，避免强调色与 badge 双重编码。
- **图标风格与画线兼容**：同组导航/动作图标使用一致的描边粗细与视觉体量，不混入明显偏细的异源描边；需要 `web-ui-svg-draw-lines` 画入动画的图标优先使用多个独立几何图元（`path` / `rect` / `circle` / `line` / `polyline` / `polygon` / `ellipse`）。单条多子路径且以闭合指令结尾的 `path` 会被补画回起点，可能跨图形连线；不兼容画线的图标显式关闭绘制入口，避免静默失效。
- **可交互指针语义**：页面跳转、链接、可点击导航项显式呈现 pointer 光标（含 `web-ui-button` 通过 `--wui-button-cursor: pointer` 承担链接语义时）；禁用态保持 not-allowed，纯展示容器不误加 pointer。

### 6.4 按钮变体、表面层级与交互反馈

- **`ghost` 用于最轻的可交互文字/图标**：透明底、无边框，只在 hover/active 时叠加中性 state layer，适合分组卡片行内动作、分区标题行右侧动作、低权重 icon button 与工具条内嵌操作；当动作需要更明显的可点击实体感时改用 `secondary`。
- **`secondary` 用于无边框实底次级动作**：以次级表面色形成轻量块面而无描边，适合卡片或浮层内需要一定重量的次级按钮；不要通过再套一层卡片或边框来强化它。
- **`glass` 留给最外层表面**：`glass` 的毛玻璃材质需要透出下方背景才有层次意义，通常用于直接落在页面/浮层外表面上的顶层悬浮控件与容器按钮，不在分组卡片内部继续叠 glass，也避免 glass 套 glass 产生边框叠边框的噪声；未知 `variant` 会回退到 `glass`，显式选择更轻的变体来表达层级。
- **避免卡片套卡片与边框套边框**：分组关系优先用分区标题、留白、`inset hairline` 与表面亮度层级表达，不在已成组的卡片内再包一层带边框的卡片；卡片内部的交互控件优先 `ghost` 或 `secondary` 这类无边框变体。
- **所有可点击元素都有 hover 与 active 反馈**：hover 仅在支持悬停的指针设备上生效，active 覆盖按下反馈；优先消费公共 `--wui-color-state-layer-hover` / `--wui-color-state-layer-active` 或组件变体内置的 surface hover/active 令牌，让浅色下加深、深色下提亮自然适配。禁用态保持不可点击且不响应 hover/active；键盘操作仍需可见 `focus-visible` 焦点态，不把静态展示容器做成可点击外观。
