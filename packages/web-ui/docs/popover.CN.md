# Popover

[English](./popover.md) | 简体中文

锚定在 `trigger` 元素上的弹出层，支持 `click`、`hover`、`focus` 与 `none` 触发模式。

## 示例

### 基础用法

点击触发元素切换浮层卡片，点击外部区域或按 Escape 关闭。

```tsx
import { lucideSparkles } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-popover placement="bottom-start">
      <web-ui-button slot="trigger" variant="secondary">
        <web-ui-icon slot="prefix" size={14} icon={lucideSparkles}></web-ui-icon>
        发布说明 v2.4
      </web-ui-button>
      <div className="flex w-64 flex-col gap-2.5 p-1 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-(--wui-color-text)">Release v2.4.0</span>
          <span className="rounded-full bg-(--wui-color-state-layer-hover) px-2 py-0.5 text-xs text-(--wui-color-text-secondary)">
            12 月 16 日
          </span>
        </div>
        <p className="m-0 text-(--wui-color-text-secondary)">
          优化玻璃浮层层次感与退场缓动曲线，并增强关闭后的键盘焦点恢复体验。
        </p>
        <div className="flex items-center gap-2 pt-1 text-xs text-(--wui-color-text-secondary)">
          <span>更新 3 个组件</span>
          <span>·</span>
          <span>无破坏性变更</span>
        </div>
      </div>
    </web-ui-popover>
  )
}
```

```vue
<template>
  <web-ui-popover placement="bottom-start">
    <web-ui-button slot="trigger" variant="secondary">
      <web-ui-icon slot="prefix" :size="14" :icon="lucideSparkles"></web-ui-icon>
      发布说明 v2.4
    </web-ui-button>
    <div class="flex w-64 flex-col gap-2.5 p-1 text-sm">
      <div class="flex items-center justify-between gap-2">
        <span class="font-semibold text-(--wui-color-text)">Release v2.4.0</span>
        <span
          class="rounded-full bg-(--wui-color-state-layer-hover) px-2 py-0.5 text-xs text-(--wui-color-text-secondary)"
        >
          12 月 16 日
        </span>
      </div>
      <p class="m-0 text-(--wui-color-text-secondary)">
        优化玻璃浮层层次感与退场缓动曲线，并增强关闭后的键盘焦点恢复体验。
      </p>
      <div class="flex items-center gap-2 pt-1 text-xs text-(--wui-color-text-secondary)">
        <span>更新 3 个组件</span>
        <span>·</span>
        <span>无破坏性变更</span>
      </div>
    </div>
  </web-ui-popover>
</template>

<script setup lang="ts">
import { lucideSparkles } from '@greypan/web-ui/icons'
</script>
```

### 悬停触发

设置 `trigger="hover"` 展示悬停名片或预览面板，指针移入面板内时保持开启。

```tsx
export default function Demo() {
  return (
    <web-ui-popover trigger="hover" placement="top-start">
      <web-ui-button slot="trigger" variant="ghost">
        <web-ui-avatar slot="prefix" name="Lin Chen" size={22}></web-ui-avatar>
        林晨
      </web-ui-button>
      <div className="flex w-64 flex-col gap-3 p-1 text-sm">
        <div className="flex items-center gap-3">
          <web-ui-avatar name="Lin Chen" size={40}></web-ui-avatar>
          <div className="flex flex-col">
            <span className="font-semibold text-(--wui-color-text)">林晨</span>
            <span className="text-xs text-(--wui-color-text-secondary)">@linchen · 设计系统</span>
          </div>
        </div>
        <p className="m-0 text-(--wui-color-text-secondary)">专注于高质感交互原语与跨框架 Web Components 体验打磨。</p>
      </div>
    </web-ui-popover>
  )
}
```

```vue
<template>
  <web-ui-popover trigger="hover" placement="top-start">
    <web-ui-button slot="trigger" variant="ghost">
      <web-ui-avatar slot="prefix" name="Lin Chen" :size="22"></web-ui-avatar>
      林晨
    </web-ui-button>
    <div class="flex w-64 flex-col gap-3 p-1 text-sm">
      <div class="flex items-center gap-3">
        <web-ui-avatar name="Lin Chen" :size="40"></web-ui-avatar>
        <div class="flex flex-col">
          <span class="font-semibold text-(--wui-color-text)">林晨</span>
          <span class="text-xs text-(--wui-color-text-secondary)">@linchen · 设计系统</span>
        </div>
      </div>
      <p class="m-0 text-(--wui-color-text-secondary)">专注于高质感交互原语与跨框架 Web Components 体验打磨。</p>
    </div>
  </web-ui-popover>
</template>
```

### 聚焦触发

设置 `trigger="focus"` 或组合 `trigger="click focus"`，在键盘聚焦时打开浮层。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-popover trigger="focus">
        <web-ui-button slot="trigger" variant="secondary">
          键盘聚焦
        </web-ui-button>
        <div className="max-w-xs text-sm">Tab 聚焦到按钮时打开，焦点离开后关闭；鼠标点击不会打开。</div>
      </web-ui-popover>
      <web-ui-popover trigger="click focus" placement="top">
        <web-ui-button slot="trigger" variant="secondary">
          点击或聚焦
        </web-ui-button>
        <div className="max-w-xs text-sm">点击可切换开关，键盘聚焦时直接打开。</div>
      </web-ui-popover>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-popover trigger="focus">
      <web-ui-button slot="trigger" variant="secondary">键盘聚焦</web-ui-button>
      <div class="max-w-xs text-sm">Tab 聚焦到按钮时打开，焦点离开后关闭；鼠标点击不会打开。</div>
    </web-ui-popover>
    <web-ui-popover trigger="click focus" placement="top">
      <web-ui-button slot="trigger" variant="secondary">点击或聚焦</web-ui-button>
      <div class="max-w-xs text-sm">点击可切换开关，键盘聚焦时直接打开。</div>
    </web-ui-popover>
  </div>
</template>
```

### 受控开启状态

设置 `trigger="none"` 关闭全部内置手势，通过 `open` 或 `show()` / `hide()` 控制显示，并监听 `open-change` 同步状态。

```tsx
import type { WebUiPopover } from '@greypan/web-ui'
import { useRef, useState } from 'react'

export default function Demo() {
  const panel = useRef<WebUiPopover>(null)
  const [open, setOpen] = useState(false)

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <web-ui-popover ref={panel} trigger="none" open={open} onopen-change={event => setOpen(event.detail.open)}>
        <web-ui-button slot="trigger" variant="secondary">
          手动锚点
        </web-ui-button>
        <div className="flex max-w-xs flex-col gap-1 text-sm">
          <span className="font-semibold">none 模式</span>
          <span>不响应手势，点击外部或按 Escape 也不会关闭。</span>
        </div>
      </web-ui-popover>
      <div className="flex flex-wrap items-center gap-2">
        <web-ui-button size="28" variant="secondary" onClick={() => panel.current?.show()}>
          show()
        </web-ui-button>
        <web-ui-button size="28" variant="secondary" onClick={() => panel.current?.hide()}>
          hide()
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">open = {String(open)}</output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <web-ui-popover ref="panel" trigger="none" :open="open" @open-change="open = $event.detail.open">
      <web-ui-button slot="trigger" variant="secondary">手动锚点</web-ui-button>
      <div class="flex max-w-xs flex-col gap-1 text-sm">
        <span class="font-semibold">none 模式</span>
        <span>不响应手势，点击外部或按 Escape 也不会关闭。</span>
      </div>
    </web-ui-popover>
    <div class="flex flex-wrap items-center gap-2">
      <web-ui-button size="28" variant="secondary" @click="panel?.show()">show()</web-ui-button>
      <web-ui-button size="28" variant="secondary" @click="panel?.hide()">hide()</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">open = {{ open }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiPopover } from '@greypan/web-ui'
import { ref, useTemplateRef } from 'vue'

const panel = useTemplateRef<WebUiPopover>('panel')
const open = ref(false)
</script>
```

## API

### 属性

| 名称               | 说明                                                                                      | 类型               | 默认值     |
| ------------------ | ----------------------------------------------------------------------------------------- | ------------------ | ---------- |
| `open`             | 弹出层可见性。                                                                            | `boolean`          | `false`    |
| `isOpen`           | 当前是否打开（只读）。                                                                    | `boolean`          | —          |
| `disabled`         | 禁用状态。                                                                                | `boolean`          | `false`    |
| `placement`        | 面板位置，默认 `bottom`。                                                                 | `Placement`        | `'bottom'` |
| `offset`           | 与锚点的距离（px）。                                                                      | `number`           | `8`        |
| `trigger`          | 触发手势集合，空格或逗号分隔：`click`、`hover`、`focus`、`none`；读回为逗号分隔的规范串。 | `string`           | `'click'`  |
| `show-delay`       | 悬停打开的延迟（毫秒）；只影响 hover 来源。                                               | `number`           | `200`      |
| `hide-delay`       | 悬停收起的延迟（毫秒）；只影响 hover 来源。                                               | `number`           | `100`      |
| `portal`           | 在主题的 overlay 容器中渲染。                                                             | `boolean`          | `false`    |
| `overlayContainer` | 显式指定面板挂载的 overlay 容器（property）。                                             | `OverlayContainer` | —          |
| `aria-label`       | 弹出层对话框的无障碍名称；未设置时回退到内置本地化标签。                                  | `string`           | —          |
| `aria-labelledby`  | 引用宿主所在根中的元素 ID 作为弹出层无障碍名称（优先级高于 `aria-label`）。               | `string`           | —          |

### 事件

| 名称          | 说明                                                                                    |
| ------------- | --------------------------------------------------------------------------------------- |
| `open-change` | 手势或 `show()` / `hide()` 改变开合时派发，`detail.open` 是当前状态；写 `open` 不派发。 |

### Slot

| 名称      | 说明                     |
| --------- | ------------------------ |
| `trigger` | 触发器；请放可交互元素。 |
| `default` | 弹出层内容。             |

### 方法

| 名称       | 说明                                                              |
| ---------- | ----------------------------------------------------------------- |
| `show()`   | 打开弹出层并派发 `open-change`；`disabled` 或已打开时不产生效果。 |
| `hide()`   | 关闭弹出层并派发 `open-change`；已关闭时不产生效果。              |
| `toggle()` | 按当前 `open` 切换，并派发 `open-change`。                        |

### CSS 自定义属性

| 名称                       | 说明                                                             | 默认值      |
| -------------------------- | ---------------------------------------------------------------- | ----------- |
| `--wui-popover-padding`    | 面板内边距；portal 模式在打开时读取。                            | `12px 16px` |
| `--wui-popover-max-height` | 面板最大高度；默认不限高，设置后超高内容滚动并使用主题化滚动条。 | `none`      |

## FAQ

### trigger 手势如何组合与关闭？

`trigger` 支持以空格或逗号组合 `click`、`hover`、`focus` 与 `none`（未知取值会被丢弃，无有效手势时回退为 `click`）。`click` 在点击或按 Enter / Space 时切换、点面板外关闭；`hover` 在指针进入后按 `show-delay` 展开、离开 trigger 与面板后按 `hide-delay` 收起（触屏指针不触发 hover）；`focus` 在键盘 `:focus-visible` 时立即展开、焦点离开 trigger 与面板后收起；`none` 关闭所有手势、外点关闭与 Escape。按 Escape 可关闭除 `none` 外的所有模式，`none` 不会拦截该按键并继续透传给外层 overlay。

### show-delay 和 hide-delay 什么时候生效？

仅作用于 hover 来源的开合；点击、焦点与程序式 `show()` / `hide()` 调用都会立即生效。

### 为什么直接写 open 不触发 open-change？

`open-change` 只在手势或 `show()` / `hide()` / `toggle()` 改变开合状态时派发。直接给 `open` 属性赋值是静默更新，不会派发 `open-change`。

### default 插槽为空时会怎样？

`default` 插槽没有内容时（`trigger` 插槽不算内容），手势不会展开面板，但 `show()` 与直接写 `open` 仍可空开。打开期间清空内容会立即收起面板且不播放退场过渡。

### trigger 插槽里应该放什么元素？

请将可交互元素（如 `<web-ui-button>` 或原生 `<button>`）作为 `trigger` 插槽的第一个元素，组件会自动将 `aria-expanded` 回写到该元素上。

### 如何实现输入框与 popover 链接之间的方向键导航？

可使用 `navigatePopoverLinks(event, input, links)`。它只处理上下方向键与焦点移动，不接管面板开合、Escape 或路由；如需让 Tab 直接离开结果区域，可将链接设为 `tabindex="-1"`。
