# 弹窗、抽屉、右键菜单与焦点框防裁切

下面的代码用来说明容器结构、受控写法和分层方式。文案、宽高和间距按实际内容调整，不是固定像素模板。Vue 3 与 React 19+ 的属性事件绑定见 [`framework-integration.md`](./framework-integration.md)。

## 1. 受控 `Dialog`

### 1.1 确认弹窗（底部左右等宽双按钮）

仅用于不可逆或高破坏性操作；可逆或软删除操作优先用 `toast` 撤回（见 [`interaction-patterns.md`](./interaction-patterns.md)）。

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

### 1.2 表单、设置弹窗与模态内提示

- `--wui-dialog-max-height` 只限制内容区高度，不包含 `header`、`footer` 和卡片上下内边距。想限制整个弹窗高度时，先减去标题栏、底部栏和上下内边距再赋值。
- 表单或单列确认弹窗通常把满宽主按钮放上面，取消按钮放下面。
- 弹窗里的 `web-ui-select`、`web-ui-combobox`、`web-ui-multi-select`、`web-ui-tooltip` 都要加 `portal`，避免被弹窗滚动区裁掉。
- 原生模态 `Dialog` 和 `Drawer` 位于浏览器 top layer，普通文档流里的 `position: fixed` 元素盖不住它们。模态内需要轻提示时，直接用 `web-ui` 自带的 `toast`（会自动迁移到最上层受管模态内部），不要手写全局 `fixed` 通知条，也不要给 `toast` 强行指定模态外的 `container`。

## 2. 受控 `Drawer`、分组卡片和移动端底部抽屉

```vue
<script setup lang="ts">
import type { WebUiDrawer, WebUiEvent } from '@greypan/web-ui'
import { computed } from 'vue'

const props = defineProps<{ open: boolean; mobile: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const captionClass = 'mx-3 mt-4 mb-1.5 text-xs text-(--wui-color-text-secondary) first:mt-1'
// 分组卡片圆角比外层浮层圆角（--wui-radius-overlay）小，比内部控件圆角大，按内外间距减出来
const groupClass = 'mb-3 overflow-hidden rounded-2xl bg-(--wui-color-surface)'
// 单行全宽按钮的外层卡片不加 overflow-hidden，防止键盘聚焦的外扩焦点框被四边裁切
const singleActionGroupClass = 'mb-3 rounded-2xl bg-(--wui-color-surface)'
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

    <!-- 可选：顶部等宽快捷操作卡片 -->
    <div class="mb-3 grid grid-cols-3 gap-2.5">
      <button
        type="button"
        class="grid w-full content-center justify-items-center gap-1 rounded-2xl border-0 bg-(--wui-color-surface) py-3 text-(--wui-color-accent) transition-[background-color] duration-(--wui-duration-press) hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)"
      >
        <span class="text-sm">动作 A</span>
      </button>
    </div>

    <!-- 分组卡片：小标题 + 圆角卡片 + 行间内缩分割线 -->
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

    <!-- 危险操作：独立成一行卡片，文字左对齐，外层不加 overflow-hidden -->
    <div :class="singleActionGroupClass">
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

注意事项：

- 固定标题必须放进原生 `slot="header"`，不要写在默认内容区里，否则正文滚动时会把标题一起滚走；再按需在宿主上加 `[--wui-drawer-content-padding-top:0px]` 收紧正文顶部间距。
- 单行全宽按钮的外层卡片不要加 `overflow-hidden`，否则键盘 Tab 聚焦时的外扩焦点框会被四边裁切。
- 页面级的 `Dialog` 和 `Drawer` 要挂在 `web-ui-layout` 的平级位置，不要放进 `web-ui-layout` 的默认插槽。移动端样式由宿主 JS 的 `mobile` 状态直接切换（见 [`framework-integration.md`](./framework-integration.md)）。
- 移动端底部抽屉的高度（`--wui-drawer-height`）按内容多少设定，上方通常留出一截可见的底层页面，让用户知道这是浮在页面上的抽屉。

## 3. `ContextMenu` 右键菜单

- 在触发元素上写 `@contextmenu.prevent` 拦掉浏览器默认右键菜单，再调组件实例的 `openAt(clientX, clientY)` 打开。页面级的 `web-ui-context-menu` 同样和 `web-ui-layout` 平级挂载。
- 菜单项用 `web-ui-dropdown-item` 和 `web-ui-dropdown-divider`。危险项放最后一组并用分割线隔开，文字颜色用 `--wui-color-danger`。
- 菜单面板自带 `--wui-radius-menu` 圆角和 `--wui-color-surface-menu` 底色，不用自己写外框圆角或阴影。

## 4. 退场保活（防关闭瞬间跳变）

`Dialog`、`Drawer` 等弹层把 `open` 翻为 `false` 后仍会播放退场动画，此时 DOM 仍然可见。若在同一帧清空内容、切换子页或释放预览，会造成标题、内容、按钮文案或宽高瞬间跳变。

- **只在 `closed` 事件或下次打开时复位/清理**：子页状态、临时表单、预览租约（如缩略图）和宿主侧待清队列，统一在 `open` 翻为 `true` 时重置，或在监听到组件派发的 `closed` 事件且当前仍为关闭态时清理。
- **对象型 prop 用保活快照渲染**：以 `target`、`prompt`、`folder` 等可空对象控制开关并驱动 `v-if` 内容时，模板读取只在拿到非空值时更新的滞留快照（仅翻 `open` 关弹窗，退场帧继续渲染上一份内容）。若同一状态在打开态也需要即时响应用户操作（如「返回修改」清空校验/冲突），则在 `open` 为 `true` 时实时透传，仅在关闭瞬间冻结退场快照并在 `closed` 后释放。

## 5. 焦点框覆盖、动画防闪烁、防裁切与防遮挡

- 推荐把页面级原生 `:focus-visible` 规则写在 `@layer base` 里（见 [`tokens-and-elevation.md`](./tokens-and-elevation.md)），这样可以直接用 Tailwind 的 `focus-visible:outline-none` 覆盖。如果项目里已经存在写在 `@layer` 之外的全局 `:focus-visible` 规则，它的优先级比 `@layer utilities` 高，需要自绘焦点样式的元素必须用专门的 `data-*` 属性在同层后面重写 `outline: none`。
- 按钮和可点击项的过渡动画只写具体属性，例如 `transition-[background-color,color,opacity]`，不要写 `transition-all`。因为 `outline-color` 默认是 `currentcolor`，写 `transition-all` 会让键盘 Tab 切换时焦点框闪一下。
- **防容器截断**：凡带有 `overflow: hidden` / `clip` / `auto` 的容器（滚动区、分组卡片、圆角裁切框），都会裁掉外扩焦点框。优先把 `overflow-hidden` 移到真正需要裁切的子元素上（如背景或缩略图），让交互宿主保留 `overflow: visible`；必须滚动或裁切的容器，四边内边距至少留出 `outline-offset + --wui-focus-ring-width`（`Dialog` 内容区可调 `--wui-dialog-desc-focus-padding`），或在该控件上改用负 `outline-offset` 走内描边。
- **防元素遮挡**：紧密排列的卡片、分割线行、表格/列表单元格和粘性顶/底栏会盖住相邻控件的外扩焦点框。在可聚焦项的 `:focus-visible` 状态上显式抬升局部层级（例如 `focus-visible:relative focus-visible:z-10`，保持低于 `--wui-layer-*`），让焦点环完整浮在同层兄弟与分割线之上。
