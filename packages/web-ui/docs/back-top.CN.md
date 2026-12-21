# Back Top

[English](./back-top.md) | 简体中文

当滚动距离达到 `threshold` 时出现在角落的回到顶部按钮（`web-ui-back-top`），点击或按 Enter / Space 即可返回页面或目标容器顶部。

## 示例

### 自定义滚动容器

在挂载后为 `scrollTarget` 赋值，将按钮绑定到指定滚动容器而非 `window`。

```tsx
import type { WebUiBackTop } from '@greypan/web-ui'
import { useEffect, useRef } from 'react'

export default function Demo() {
  const boxRef = useRef<HTMLDivElement>(null)
  const backTopRef = useRef<WebUiBackTop>(null)

  useEffect(() => {
    const box = boxRef.current
    if (box && backTopRef.current) backTopRef.current.scrollTarget = box
  }, [])

  return (
    <div ref={boxRef} className="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
      {Array.from({ length: 20 }, (_, index) => (
        <p key={index} className="m-0 py-1 text-sm">
          滚动容器第 {index + 1} 行
        </p>
      ))}
      <web-ui-back-top ref={backTopRef} threshold={100}></web-ui-back-top>
    </div>
  )
}
```

```vue
<template>
  <div ref="box" class="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
    <p v-for="row in rows" :key="row" class="m-0 py-1 text-sm">{{ row }}</p>
    <web-ui-back-top ref="backTop" :threshold="100"></web-ui-back-top>
  </div>
</template>

<script setup lang="ts">
import type { WebUiBackTop } from '@greypan/web-ui'
import { onMounted, useTemplateRef } from 'vue'

const rows = Array.from({ length: 20 }, (_, index) => `滚动容器第 ${index + 1} 行`)
const box = useTemplateRef<HTMLDivElement>('box')
const backTop = useTemplateRef<WebUiBackTop>('backTop')

onMounted(() => {
  if (box.value && backTop.value) backTop.value.scrollTarget = box.value
})
</script>
```

### 自定义内容

在 `default` slot 中放入自定义内容以替换默认的上箭头按钮。

```tsx
import type { WebUiBackTop } from '@greypan/web-ui'
import { useEffect, useRef } from 'react'

export default function Demo() {
  const boxRef = useRef<HTMLDivElement>(null)
  const backTopRef = useRef<WebUiBackTop>(null)

  useEffect(() => {
    const box = boxRef.current
    if (box && backTopRef.current) backTopRef.current.scrollTarget = box
  }, [])

  return (
    <div ref={boxRef} className="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
      {Array.from({ length: 20 }, (_, index) => (
        <p key={index} className="m-0 py-1 text-sm">
          滚动容器第 {index + 1} 行
        </p>
      ))}
      <web-ui-back-top ref={backTopRef} threshold={100}>
        <web-ui-button variant="primary">回到顶部</web-ui-button>
      </web-ui-back-top>
    </div>
  )
}
```

```vue
<template>
  <div ref="box" class="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
    <p v-for="row in rows" :key="row" class="m-0 py-1 text-sm">{{ row }}</p>
    <web-ui-back-top ref="backTop" :threshold="100">
      <web-ui-button variant="primary">回到顶部</web-ui-button>
    </web-ui-back-top>
  </div>
</template>

<script setup lang="ts">
import type { WebUiBackTop } from '@greypan/web-ui'
import { onMounted, useTemplateRef } from 'vue'

const rows = Array.from({ length: 20 }, (_, index) => `滚动容器第 ${index + 1} 行`)
const box = useTemplateRef<HTMLDivElement>('box')
const backTop = useTemplateRef<WebUiBackTop>('backTop')

onMounted(() => {
  if (box.value && backTop.value) backTop.value.scrollTarget = box.value
})
</script>
```

### 立即回到顶部

设置 `scroll-behavior="auto"` 跳过平滑滚动，点击后直接回到顶部。

```tsx
import type { WebUiBackTop } from '@greypan/web-ui'
import { useEffect, useRef } from 'react'

export default function Demo() {
  const boxRef = useRef<HTMLDivElement>(null)
  const backTopRef = useRef<WebUiBackTop>(null)

  useEffect(() => {
    const box = boxRef.current
    if (box && backTopRef.current) backTopRef.current.scrollTarget = box
  }, [])

  return (
    <div ref={boxRef} className="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
      {Array.from({ length: 20 }, (_, index) => (
        <p key={index} className="m-0 py-1 text-sm">
          滚动容器第 {index + 1} 行
        </p>
      ))}
      <web-ui-back-top ref={backTopRef} threshold={100} scrollBehavior="auto"></web-ui-back-top>
    </div>
  )
}
```

```vue
<template>
  <div ref="box" class="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
    <p v-for="row in rows" :key="row" class="m-0 py-1 text-sm">{{ row }}</p>
    <web-ui-back-top ref="backTop" :threshold="100" scroll-behavior="auto"></web-ui-back-top>
  </div>
</template>

<script setup lang="ts">
import type { WebUiBackTop } from '@greypan/web-ui'
import { onMounted, useTemplateRef } from 'vue'

const rows = Array.from({ length: 20 }, (_, index) => `滚动容器第 ${index + 1} 行`)
const box = useTemplateRef<HTMLDivElement>('box')
const backTop = useTemplateRef<WebUiBackTop>('backTop')

onMounted(() => {
  if (box.value && backTop.value) backTop.value.scrollTarget = box.value
})
</script>
```

## API

### 属性

| 名称              | 说明                                                                                       | 类型                    | 默认值                      |
| ----------------- | ------------------------------------------------------------------------------------------ | ----------------------- | --------------------------- |
| `aria-label`      | 按钮名称。宿主值优先；否则使用插槽内容的可访问名称，默认内容回退为内置英文 `Back to top`。 | `string`                | `'Back to top'`（英文文档） |
| `scroll-behavior` | 滚动行为：`smooth`（默认）或 `auto`；主题要求减少动效时立即滚动。                          | `'smooth' \| 'auto'`    | `'smooth'`                  |
| `visible`         | 当前可见状态，由滚动位置驱动。                                                             | `boolean`               | `false`                     |
| `scrollTarget`    | 滚动容器，`window`（默认）或 `HTMLElement`（property）。                                   | `HTMLElement \| Window` | `window`                    |
| `threshold`       | 显示按钮的滚动阈值（px）。                                                                 | `number`                | `200`                       |

### Slot

| 名称      | 说明             |
| --------- | ---------------- |
| `default` | 自定义按钮内容。 |

### 方法

| 名称      | 说明                                     |
| --------- | ---------------------------------------- |
| `toTop()` | 滚动回顶部；主题要求减少动效时立即滚动。 |

### CSS 自定义属性

| 名称                      | 说明                     | 默认值                            |
| ------------------------- | ------------------------ | --------------------------------- |
| `--wui-back-top-position` | CSS 定位                 | `fixed`                           |
| `--wui-back-top-z-index`  | 层级                     | `var(--wui-layer-auxiliary, 200)` |
| `--wui-back-top-top`      | 上偏移（仅 window 模式） | `auto`                            |
| `--wui-back-top-right`    | 右偏移                   | `20px`                            |
| `--wui-back-top-bottom`   | 下偏移                   | `20px`                            |
| `--wui-back-top-left`     | 左偏移                   | `auto`                            |

## FAQ

### 如何将 web-ui-back-top 绑定到自定义滚动容器？

`scrollTarget` 是 DOM property 而非 attribute，需在挂载后通过 ref（`useEffect` / `onMounted`）赋值。`<web-ui-back-top>` 必须放在滚动容器内部，赋值后会以 `position: sticky` 停在容器底部角落，偏移由 `--wui-back-top-left`、`--wui-back-top-right` 与 `--wui-back-top-bottom` 控制（`--wui-back-top-top` 仅在 `window` 模式下生效）。`window`（`fixed`）模式会自动叠加 `--wui-safe-area-*`（可设 `--wui-safe-area-*: 0px` 关闭），容器（`sticky`）模式不会叠加安全区偏移。

### 减少动效设置如何影响滚动行为？

当主题设为 `motion="reduced"`，或设为 `motion="system"` 且系统偏好减少动效时，点击、按 Enter / Space 或调用 `toTop()` 都会立即跳回顶部，即使 `scroll-behavior` 为 `smooth` 或容器 CSS 指定了 `scroll-behavior: smooth`。

### 使用自定义 slot 内容时如何设置 aria-label？

宿主保持 `role="button"`，点击、Enter 和 Space 都会触发 `toTop()`。无障碍名称优先取宿主的 `aria-label`，其次取 slot 内容，默认图标则回退为内置英文 `Back to top`（不随文档 `lang` 变化）。自定义内容无可见文本或需要本地化默认标签时，请在宿主上设置 `aria-label`。
