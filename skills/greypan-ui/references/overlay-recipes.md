# 浮层、分组卡片范例与框架绑定说明

> 所有示例仅演示容器结构与 `@greypan/web-ui` 契约，文案与类名为通用占位符。可按实际需求替换内容结构与样式。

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
    class="[--wui-dialog-width:320px]"
    @open-change="handleOpenChange"
  >
    <div slot="header" class="min-w-0 wrap-anywhere">确认标题</div>
    <p class="m-0 text-sm leading-6 text-(--wui-color-text-secondary)">说明文案</p>
    <div slot="footer" class="flex gap-3">
      <web-ui-button full variant="secondary" :disabled="busy" @click="emit('cancel')">取消</web-ui-button>
      <web-ui-button full :variant="danger ? 'danger' : 'primary'" :loading="busy" @click="emit('confirm')">
        确认操作
      </web-ui-button>
    </div>
  </web-ui-dialog>
</template>
```

### 1.2 表单 / 设置弹窗（`closable` + 竖排 footer + `--wui-dialog-max-height`）

- `--wui-dialog-max-height` 作用于**内容区**（`.desc`），不含 `header`、`footer` 与卡片垂直 padding。若要限制整卡高度，先减去 chrome 占用再赋值。
- 竖排确认/提交场景：默认插槽 `slot="footer"` 放满宽主按钮在上、次按钮在下。
- 弹窗内的 `web-ui-select` / `web-ui-combobox` / `web-ui-multi-select` / `web-ui-tooltip` 加 `portal`，避免被滚动容器裁剪。

## 2. 受控 `Drawer` + iOS 分组卡片 + 窄屏 Bottom Sheet

```vue
<script setup lang="ts">
import type { WebUiDrawer, WebUiEvent } from '@greypan/web-ui'
import { computed } from 'vue'

const props = defineProps<{ open: boolean; mobile: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const captionClass = 'mx-3.5 mt-4 mb-1.5 text-xs text-(--wui-color-text-secondary) first:mt-1'
const groupClass = 'mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface)'
const rowClass =
  "relative box-border flex min-h-10 items-center justify-between gap-4 px-4 py-2 not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--wui-color-border)"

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
    class="[--wui-drawer-width:360px] [--wui-drawer-content-padding-top:0px]"
    :class="mobile ? '[--wui-drawer-height:85vh] [--wui-drawer-inset:0px]' : undefined"
    @open-change="handleOpenChange"
  >
    <div slot="header" class="min-w-0 truncate text-[length:var(--wui-font-size-title,18px)] font-semibold leading-[1.2]">
      面板标题
    </div>

    <!-- 可选：顶部等宽快捷动作卡片网格 -->
    <div class="mb-3 grid grid-cols-3 gap-2.5">
      <button
        type="button"
        class="grid h-16 w-full content-center justify-items-center gap-1 rounded-[18px] border-0 bg-(--wui-color-surface) text-(--wui-color-accent) transition-[background-color] duration-(--wui-duration-press) hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)"
      >
        <span class="text-sm">动作 A</span>
      </button>
    </div>

    <!-- 分组卡片：轻量标题 + rounded-[18px] + min-h-10 + inset hairline -->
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
        class="min-h-10 w-full rounded-[18px] border-0 bg-transparent px-4 py-2 text-left text-(--wui-color-danger) transition-[background-color] duration-(--wui-duration-press) hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)"
      >
        破坏性操作
      </button>
    </div>
  </web-ui-drawer>
</template>
```

> 关键说明：应用壳级 `Dialog` / `Drawer` 放在 `web-ui-layout` 的**同级节点**，不要放进未具名 `slot` 的 `web-ui-layout` light DOM 子树。正因如此，同级浮层的窄屏样式应由宿主 `mobile` 状态直接切换（如上方 `:class`），不要依赖仅匹配 `web-ui-layout[mobile]` 后代的 `mobile:` 变体。

## 3. `ContextMenu` 锚定浮层

- 右键/命令式打开使用组件实例方法 `openAt(clientX, clientY)`，内部菜单项配合 `web-ui-dropdown-item` 与 `web-ui-dropdown-divider`；危险菜单项放在末组并用分割线隔开，前景设为 `--wui-color-danger`。
- 浮层面板默认自动继承 `--wui-radius-menu`（`22px`）与 `--wui-color-surface-menu`，无需手写外框圆角或阴影。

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
    style={{ '--wui-dialog-width': '360px' }}
    onopen-change={e => {
      if (e.target === e.currentTarget && !e.detail.open && !busy) onCancel()
    }}
  />
  ```
- **事件语义**：标准 DOM 事件（`input` / `change` / `focus` / `blur`）用 camelCase handler；kebab-case 自定义事件（如 `open-change`）用精确的 `on<event>` 绑定（如 `onopen-change`）。

## 5. 焦点环豁免与过渡防闪

- 若 `global.css` 存在非分层通用 `:focus-visible` 规则（权重高于 Tailwind `@layer utilities`），需要自绘焦点态的元素通过专用 `data-*` 属性在同层后面重写 `outline: none`，避免假设 `focus-visible:outline-none` 会生效。
- 交互控件使用定向属性过渡（如 `transition-[background-color,color,opacity]`），不要用 `transition-all`——`outline-color` 初始为 `currentcolor`，全属性过渡会让键盘 Tab 焦点环出现黑→蓝闪烁。
- 滚动容器内的首行/末行控件预留至少 `6px` 内边距（`outline-offset: 2px` + `--wui-focus-ring-width: 3px` = `5px`），防止焦点环被裁剪。
