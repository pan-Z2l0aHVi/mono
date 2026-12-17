# Popover

[English](./popover.md) | 简体中文

锚定在 `trigger` 元素上的弹出层，支持 `click`、`hover`、`focus` 与 `none` 触发模式。

## 示例

### 基础用法

点击 trigger 切换面板开合，点击面板外或按 Escape 关闭。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [count, setCount] = useState(0)
  const [last, setLast] = useState('-')

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <web-ui-popover
        onopen-change={event => {
          setCount(value => value + 1)
          setLast(event.detail.open ? 'true' : 'false')
        }}
      >
        <web-ui-button slot="trigger" variant="secondary">
          显示详情
        </web-ui-button>
        <div className="flex max-w-xs flex-col gap-1 text-sm">
          <span className="font-semibold">发布详情</span>
          <span>面板放任意节点；点触发器切换，点外面或按 Escape 关闭。</span>
        </div>
      </web-ui-popover>
      <output className="text-sm text-(--wui-color-text-secondary)">
        open-change：{count} 次 · 最后一次 detail.open = {last}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <web-ui-popover @open-change="onOpenChange">
      <web-ui-button slot="trigger" variant="secondary">显示详情</web-ui-button>
      <div class="flex max-w-xs flex-col gap-1 text-sm">
        <span class="font-semibold">发布详情</span>
        <span>面板放任意节点；点触发器切换，点外面或按 Escape 关闭。</span>
      </div>
    </web-ui-popover>
    <output class="text-sm text-(--wui-color-text-secondary)">
      open-change：{{ count }} 次 · 最后一次 detail.open = {{ last }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEvent, WebUiPopover } from '@greypan/web-ui'
import { ref } from 'vue'

const count = ref(0)
const last = ref('-')

function onOpenChange(event: WebUiEvent<WebUiPopover, 'open-change'>) {
  count.value += 1
  last.value = event.detail.open ? 'true' : 'false'
}
</script>
```

### 悬停触发

设置 `trigger="hover"` 实现带延迟的悬停开合，指针移入面板不会收起。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [last, setLast] = useState('-')

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <web-ui-popover
        trigger="hover"
        placement="top"
        onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}
      >
        <web-ui-button slot="trigger" variant="secondary">
          悬停我
        </web-ui-button>
        <div className="max-w-xs text-sm">悬停显示的面板；移进面板内仍然开着，离开 100ms 后才收起。</div>
      </web-ui-popover>
      <output className="text-sm text-(--wui-color-text-secondary)">最后一次 detail.open = {last}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <web-ui-popover trigger="hover" placement="top" @open-change="last = $event.detail.open ? 'true' : 'false'">
      <web-ui-button slot="trigger" variant="secondary">悬停我</web-ui-button>
      <div class="max-w-xs text-sm">悬停显示的面板；移进面板内仍然开着，离开 100ms 后才收起。</div>
    </web-ui-popover>
    <output class="text-sm text-(--wui-color-text-secondary)">最后一次 detail.open = {{ last }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const last = ref('-')
</script>
```

### 聚焦触发

设置 `trigger="focus"` 或组合手势（如 `trigger="click focus"`）在键盘聚焦时展开。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [last, setLast] = useState('-')

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-popover trigger="focus" onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}>
          <web-ui-button slot="trigger" variant="secondary">
            键盘聚焦
          </web-ui-button>
          <div className="max-w-xs text-sm">Tab 走到这个按钮时展开，焦点离开后收起；用鼠标点它不会开。</div>
        </web-ui-popover>
        <web-ui-popover trigger="click focus" placement="top">
          <web-ui-button slot="trigger" variant="secondary">
            点击或聚焦
          </web-ui-button>
          <div className="max-w-xs text-sm">点击切换开合，键盘聚焦直接展开。</div>
        </web-ui-popover>
      </div>
      <output className="text-sm text-(--wui-color-text-secondary)">「键盘聚焦」最近一次 detail.open = {last}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-popover trigger="focus" @open-change="last = $event.detail.open ? 'true' : 'false'">
        <web-ui-button slot="trigger" variant="secondary">键盘聚焦</web-ui-button>
        <div class="max-w-xs text-sm">Tab 走到这个按钮时展开，焦点离开后收起；用鼠标点它不会开。</div>
      </web-ui-popover>
      <web-ui-popover trigger="click focus" placement="top">
        <web-ui-button slot="trigger" variant="secondary">点击或聚焦</web-ui-button>
        <div class="max-w-xs text-sm">点击切换开合，键盘聚焦直接展开。</div>
      </web-ui-popover>
    </div>
    <output class="text-sm text-(--wui-color-text-secondary)">「键盘聚焦」最近一次 detail.open = {{ last }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const last = ref('-')
</script>
```

### 受控开启状态

设置 `trigger="none"` 关闭所有内置手势，仅通过 `open` 或 `show()` / `hide()` 控制开合。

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
          手动开合
        </web-ui-button>
        <div className="flex max-w-xs flex-col gap-1 text-sm">
          <span className="font-semibold">none 模式</span>
          <span>不响应手势；点击面板外或按 Escape 也不关闭。</span>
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
      <web-ui-button slot="trigger" variant="secondary">手动开合</web-ui-button>
      <div class="flex max-w-xs flex-col gap-1 text-sm">
        <span class="font-semibold">none 模式</span>
        <span>不响应手势；点击面板外或按 Escape 也不关闭。</span>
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

| 名称                       | 说明                                                             | 默认值     |
| -------------------------- | ---------------------------------------------------------------- | ---------- |
| `--wui-popover-padding`    | 面板内边距；portal 模式在打开时读取。                            | `8px 12px` |
| `--wui-popover-max-height` | 面板最大高度；默认不限高，设置后超高内容滚动并使用主题化滚动条。 | `none`     |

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

请将可交互元素（如 `<web-ui-button>` 或原生 `<button>`）作为 `trigger` 插槽的第一个元素，组件会自动将 `aria-expanded` 与 `aria-controls` 回写到该元素上。

### 如何实现输入框与 popover 链接之间的方向键导航？

可使用 `navigatePopoverLinks(event, input, links)`。它只处理上下方向键与焦点移动，不接管面板开合、Escape 或路由；如需让 Tab 直接离开结果区域，可将链接设为 `tabindex="-1"`。
