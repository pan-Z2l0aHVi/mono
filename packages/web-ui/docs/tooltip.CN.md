# Tooltip

[English](./tooltip.md) | 简体中文

默认由悬停触发的浮动 tooltip 组件，支持纯文本 `content` 属性、富文本 `content` slot、自定义延迟与多种触发手势。

## 示例

### 基础用法

在默认 slot 放入触发元素并通过 `content` 提供纯文本提示；指针在相邻 tooltip 间移动时会立即切换。

```tsx
import { lucideCopy, lucideLink, lucideRedo2, lucideTrash2, lucideUndo2 } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="inline-flex items-center gap-1 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-1.5 shadow-xs">
      <web-ui-tooltip content="撤销 (⌘Z)">
        <web-ui-button icon size="32" variant="ghost" aria-label="撤销">
          <web-ui-icon icon={lucideUndo2} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="重做 (⇧⌘Z)">
        <web-ui-button icon size="32" variant="ghost" aria-label="重做">
          <web-ui-icon icon={lucideRedo2} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <div className="mx-1 h-4 w-px bg-(--wui-color-border)"></div>
      <web-ui-tooltip content="复制所选内容 (⌘C)">
        <web-ui-button icon size="32" variant="ghost" aria-label="复制">
          <web-ui-icon icon={lucideCopy} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="复制链接">
        <web-ui-button icon size="32" variant="ghost" aria-label="复制链接">
          <web-ui-icon icon={lucideLink} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="移到废纸篓 (⌫)">
        <web-ui-button icon size="32" variant="ghost" aria-label="删除">
          <web-ui-icon icon={lucideTrash2} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
    </div>
  )
}
```

```vue
<template>
  <div
    class="inline-flex items-center gap-1 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-1.5 shadow-xs"
  >
    <web-ui-tooltip content="撤销 (⌘Z)">
      <web-ui-button icon size="32" variant="ghost" aria-label="撤销">
        <web-ui-icon :icon="lucideUndo2" :size="16"></web-ui-icon>
      </web-ui-button>
    </web-ui-tooltip>
    <web-ui-tooltip content="重做 (⇧⌘Z)">
      <web-ui-button icon size="32" variant="ghost" aria-label="重做">
        <web-ui-icon :icon="lucideRedo2" :size="16"></web-ui-icon>
      </web-ui-button>
    </web-ui-tooltip>
    <div class="mx-1 h-4 w-px bg-(--wui-color-border)"></div>
    <web-ui-tooltip content="复制所选内容 (⌘C)">
      <web-ui-button icon size="32" variant="ghost" aria-label="复制">
        <web-ui-icon :icon="lucideCopy" :size="16"></web-ui-icon>
      </web-ui-button>
    </web-ui-tooltip>
    <web-ui-tooltip content="复制链接">
      <web-ui-button icon size="32" variant="ghost" aria-label="复制链接">
        <web-ui-icon :icon="lucideLink" :size="16"></web-ui-icon>
      </web-ui-button>
    </web-ui-tooltip>
    <web-ui-tooltip content="移到废纸篓 (⌫)">
      <web-ui-button icon size="32" variant="ghost" aria-label="删除">
        <web-ui-icon :icon="lucideTrash2" :size="16"></web-ui-icon>
      </web-ui-button>
    </web-ui-tooltip>
  </div>
</template>

<script setup lang="ts">
import { lucideCopy, lucideLink, lucideRedo2, lucideTrash2, lucideUndo2 } from '@greypan/web-ui/icons'
</script>
```

### 富文本内容

通过直接子元素声明 `slot="content"`，用富文本结构替代纯文本 `content`。

```tsx
import { lucideInfo } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-tooltip>
        <web-ui-button icon variant="ghost" aria-label="查看快捷键">
          <web-ui-icon icon={lucideInfo}></web-ui-icon>
        </web-ui-button>
        <div slot="content" className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">快捷键</span>
          <span>
            按 <kbd className="rounded border border-(--wui-color-border) px-1 font-mono text-xs">⌘K</kbd> 打开命令面板
          </span>
        </div>
      </web-ui-tooltip>
      <span className="text-sm text-(--wui-color-text-secondary)">将指针悬停在图标按钮上</span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-tooltip>
      <web-ui-button icon variant="ghost" aria-label="查看快捷键">
        <web-ui-icon :icon="lucideInfo"></web-ui-icon>
      </web-ui-button>
      <div slot="content" class="flex flex-col gap-1 text-sm">
        <span class="font-semibold">快捷键</span>
        <span>
          按 <kbd class="rounded border border-(--wui-color-border) px-1 font-mono text-xs">⌘K</kbd> 打开命令面板
        </span>
      </div>
    </web-ui-tooltip>
    <span class="text-sm text-(--wui-color-text-secondary)">将指针悬停在图标按钮上</span>
  </div>
</template>

<script setup lang="ts">
import { lucideInfo } from '@greypan/web-ui/icons'
</script>
```

### 延迟

通过 `show-delay` 和 `hide-delay` 调整悬停时序，或设置 `disabled` 禁用全部触发。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-tooltip content="无延迟立即出现" show-delay={0} hide-delay={0}>
        <web-ui-button variant="secondary">立即提示</web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="禁用时不会显示" disabled>
        <web-ui-button variant="secondary">已禁用提示</web-ui-button>
      </web-ui-tooltip>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-tooltip content="无延迟立即出现" :show-delay="0" :hide-delay="0">
      <web-ui-button variant="secondary">立即提示</web-ui-button>
    </web-ui-tooltip>
    <web-ui-tooltip content="禁用时不会显示" disabled>
      <web-ui-button variant="secondary">已禁用提示</web-ui-button>
    </web-ui-tooltip>
  </div>
</template>
```

### 触发方式与事件

通过 `trigger` 配置 `hover`、`click`、`focus` 或 `none`，配合 `show()` / `hide()` 与 `open-change` 同步可见性。

```tsx
import type { WebUiTooltip } from '@greypan/web-ui'
import { useRef, useState } from 'react'

export default function Demo() {
  const hint = useRef<WebUiTooltip>(null)
  const [last, setLast] = useState('—')

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-tooltip
          content="点击打开，再次点击关闭"
          trigger="click"
          onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}
        >
          <web-ui-button variant="secondary">点击触发</web-ui-button>
        </web-ui-tooltip>
        <web-ui-tooltip
          ref={hint}
          content="仅响应 show() / hide()"
          trigger="none"
          onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}
        >
          <web-ui-button variant="secondary" onClick={() => hint.current?.show()}>
            show()
          </web-ui-button>
        </web-ui-tooltip>
        <web-ui-button size="28" variant="secondary" onClick={() => hint.current?.hide()}>
          hide()
        </web-ui-button>
      </div>
      <output className="text-sm text-(--wui-color-text-secondary)">open-change: detail.open = {last}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-tooltip
        content="点击打开，再次点击关闭"
        trigger="click"
        @open-change="last = $event.detail.open ? 'true' : 'false'"
      >
        <web-ui-button variant="secondary">点击触发</web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip
        ref="hint"
        content="仅响应 show() / hide()"
        trigger="none"
        @open-change="last = $event.detail.open ? 'true' : 'false'"
      >
        <web-ui-button variant="secondary" @click="hint?.show()">show()</web-ui-button>
      </web-ui-tooltip>
      <web-ui-button size="28" variant="secondary" @click="hint?.hide()">hide()</web-ui-button>
    </div>
    <output class="text-sm text-(--wui-color-text-secondary)">open-change: detail.open = {{ last }}</output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiTooltip } from '@greypan/web-ui'
import { ref, useTemplateRef } from 'vue'

const hint = useTemplateRef<WebUiTooltip>('hint')
const last = ref('—')
</script>
```

## API

### 属性

| 名称               | 说明                                                                                      | 类型               | 默认值    |
| ------------------ | ----------------------------------------------------------------------------------------- | ------------------ | --------- |
| `placement`        | tooltip 位置，默认 `top`。                                                                | `Placement`        | `'top'`   |
| `trigger`          | 触发手势集合，空格或逗号分隔：`click`、`hover`、`focus`、`none`；读回为逗号分隔的规范串。 | `string`           | `'hover'` |
| `show-delay`       | 悬停打开的延迟（毫秒）；只影响 hover 来源。                                               | `number`           | `200`     |
| `hide-delay`       | 悬停收起的延迟（毫秒）；只影响 hover 来源。                                               | `number`           | `100`     |
| `disabled`         | 禁用状态。                                                                                | `boolean`          | `false`   |
| `offset`           | 与触发器的距离（px）。                                                                    | `number`           | `6`       |
| `content`          | 提示文本，是 `content` 插槽的纯文本替代。                                                 | `string`           | `''`      |
| `open`             | 可见性。                                                                                  | `boolean`          | `false`   |
| `isOpen`           | 当前是否可见（只读）。                                                                    | `boolean`          | —         |
| `portal`           | 在主题的 overlay 容器中渲染。                                                             | `boolean`          | `false`   |
| `overlayContainer` | 显式指定面板挂载的 overlay 容器（property）。                                             | `OverlayContainer` | —         |

### 事件

| 名称          | 说明                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------- |
| `open-change` | 手势或 `show()` / `hide()` 改变可见性时派发，`detail.open` 是当前状态；写 `open` 不派发。 |

### Slot

| 名称      | 说明                                |
| --------- | ----------------------------------- |
| `default` | 触发器。                            |
| `content` | 提示面板内容，替代 `content` 属性。 |

### 方法

| 名称       | 说明                                               |
| ---------- | -------------------------------------------------- |
| `show()`   | 打开提示，派发 `open-change`；`none` 下同样可用。  |
| `hide()`   | 收起提示，派发 `open-change`；已收起时不产生效果。 |
| `toggle()` | 按当前可见性切换，并派发 `open-change`。           |

### 行为说明

`trigger` 里的每个手势各接各的事件，可以任意组合；未知取值会被丢弃，一个已知手势都没写时回退到默认的 `hover`。

- `click`：点触发器切换，点提示外面收起；键盘激活（Enter / Space）与点击同等对待，不播入场动画。
- `hover`：指针进入按 `show-delay` 显示；指针离开触发器与面板后按 `hide-delay` 收起；仅当 `trigger` 包含 `focus` 时焦点会保持提示打开。触屏指针不算。
- `focus`：键盘聚焦（`:focus-visible`）直接显示，不播入场动画；焦点离开触发器与面板后收起。
- `none`：不接受任何手势，点外面和 Escape 都不关闭；只能由 `open` 属性或 `show()` / `hide()` 控制。

`show-delay` / `hide-delay` 只作用于 hover 来源的开合；点击、焦点与程序式调用都立即生效。

提示能否显示看的是有没有内容：`content` 文本或至少一个 `slot="content"` 节点。没有内容时手势不显示，`show()` 与写 `open` 仍可空开。关闭态新增内容不会显示提示；显示期间内容清空时立即收起，不播退场过渡。

`click` 包含外点关闭，`focus` 包含焦点离开关闭；Escape 关闭所有非 `none` 的提示。

`open` 是组件自行管理的可见性属性。手势和 `show()` / `hide()` 都会更新它，直接给 property 赋值也会显示或隐藏提示，但该写入是静默的，不派发 `open-change`。

一个 tooltip 显示后，把指针移到相邻 tooltip 会立即切换。

打开时把提示文本写到触发器可聚焦元素的 `aria-description`，包括该元素内部的原生控件；关闭时还原原值。读屏描述不使用 `aria-describedby`：面板和触发器通常位于不同的 DOM 树中，IDREF 无法跨树解析。

### CSS 自定义属性

| 名称                      | 说明         | 默认值                            |
| ------------------------- | ------------ | --------------------------------- |
| `--wui-tooltip-max-width` | 提示最大宽度 | `240px`                           |
| `--wui-tooltip-font-size` | 提示字号     | `13px`                            |
| `--wui-tooltip-color`     | 提示文字颜色 | `var(--wui-color-text-secondary)` |

## FAQ

### 为什么 Tooltip 默认仅悬停触发，而不是悬停加聚焦？

键盘与读屏用户应从 trigger 自身的可见标签或 `aria-label` 获取关键信息，避免每次聚焦都弹出短暂面板干扰操作。tooltip 应作为指针用户的补充提示，仅当它确实承担元素的可访问描述时（如已配 `aria-label` 的图标按钮）再设置 `trigger="hover focus"`。

### trigger="none"、disabled 与 open 对事件和延迟有何影响？

`none` 会禁用全部手势、点外关闭与 Escape，仅能通过 `open` 或 `show()` / `hide()` 控制；与其他手势同时写时以 `none` 为准并在开发期打印 warning。设置 `disabled` 会立即收起已显示的 tooltip 并取消待执行延迟，且不派发 `open-change`。直接写入 `open` 是静默的，只有手势与 `show()` / `hide()` 会派发 `open-change`。`show-delay` / `hide-delay` 仅对 hover 生效。

### 使用富文本 content slot 有哪些要求？

带有 `slot="content"` 的元素必须是 `<web-ui-tooltip>` 的直接子节点，默认 slot 中的 trigger 元素不应设置 `slot` 属性。
