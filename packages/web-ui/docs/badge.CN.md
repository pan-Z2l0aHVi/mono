# Badge

[English](./badge.md) | 简体中文

在默认插槽内容的一角叠加通知计数或状态圆点，留空时也可作为行内角标独立使用。

## 示例

### 基础用法

在默认插槽中包裹目标元素并传入 `count` 即可显示角标，需要展示 `0` 时添加 `show-zero`。

```tsx
import { lucideBell } from '@greypan/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge count={5}>
        <web-ui-button variant="secondary">消息</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={7}>
        <web-ui-icon icon={lucideBell} size={22}></web-ui-icon>
      </web-ui-badge>

      <web-ui-badge count={0}>
        <web-ui-button variant="secondary">草稿（count 为 0）</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={0} show-zero>
        <web-ui-button variant="secondary">收件箱（show-zero）</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge :count="5">
      <web-ui-button variant="secondary">消息</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="7">
      <web-ui-icon :icon="lucideBell" :size="22"></web-ui-icon>
    </web-ui-badge>

    <web-ui-badge :count="0">
      <web-ui-button variant="secondary">草稿（count 为 0）</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="0" show-zero>
      <web-ui-button variant="secondary">收件箱（show-zero）</web-ui-button>
    </web-ui-badge>
  </div>
</template>

<script setup lang="ts">
import { lucideBell } from '@greypan/icons'
</script>
```

### 数量限制

`count` 超过 `max`（默认 `99`）时显示 `max+`。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge count={128}>
        <web-ui-button variant="secondary">默认上限 99</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={10} max={9}>
        <web-ui-button variant="secondary">max 为 9</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={99999} max={9999}>
        <web-ui-button variant="secondary">max 为 9999</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge :count="128">
      <web-ui-button variant="secondary">默认上限 99</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="10" :max="9">
      <web-ui-button variant="secondary">max 为 9</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="99999" :max="9999">
      <web-ui-button variant="secondary">max 为 9999</web-ui-button>
    </web-ui-badge>
  </div>
</template>
```

### 圆点模式

设置 `dot` 后无论 `count` 为何值，都只渲染一个状态圆点而不显示数字。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge dot>
        <web-ui-button variant="secondary">新消息</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={5} dot>
        <web-ui-button variant="secondary">dot 优先于数字</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={0} dot>
        <web-ui-button variant="secondary">count 为 0 也照画</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge dot>
      <web-ui-button variant="secondary">新消息</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="5" dot>
      <web-ui-button variant="secondary">dot 优先于数字</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="0" dot>
      <web-ui-button variant="secondary">count 为 0 也照画</web-ui-button>
    </web-ui-badge>
  </div>
</template>
```

### 位置

通过 `placement` 将角标固定在内容盒的四个角之一（默认 `top-right`）。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge count={1} placement="top-right">
        <web-ui-button variant="secondary">top-right（默认）</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={2} placement="top-left">
        <web-ui-button variant="secondary">top-left</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={3} placement="bottom-right">
        <web-ui-button variant="secondary">bottom-right</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={4} placement="bottom-left">
        <web-ui-button variant="secondary">bottom-left</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge :count="1" placement="top-right">
      <web-ui-button variant="secondary">top-right（默认）</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="2" placement="top-left">
      <web-ui-button variant="secondary">top-left</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="3" placement="bottom-right">
      <web-ui-button variant="secondary">bottom-right</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="4" placement="bottom-left">
      <web-ui-button variant="secondary">bottom-left</web-ui-button>
    </web-ui-badge>
  </div>
</template>
```

### 偏移量

使用 `offset-x` 和 `offset-y` 在选定角位上按像素微调角标位置。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge count={8} offset-x={-4} offset-y={4}>
        <web-ui-button variant="secondary">数字往内收</web-ui-button>
      </web-ui-badge>

      <web-ui-badge dot offset-x={-6} offset-y={6}>
        <web-ui-button variant="secondary">圆点同样吃偏移</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={8} offset-x={10} offset-y={-10}>
        <web-ui-button variant="secondary">向外推开</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge :count="8" :offset-x="-4" :offset-y="4">
      <web-ui-button variant="secondary">数字往内收</web-ui-button>
    </web-ui-badge>

    <web-ui-badge dot :offset-x="-6" :offset-y="6">
      <web-ui-button variant="secondary">圆点同样吃偏移</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="8" :offset-x="10" :offset-y="-10">
      <web-ui-button variant="secondary">向外推开</web-ui-button>
    </web-ui-badge>
  </div>
</template>
```

### 独立使用

默认插槽留空时，角标会回到行内流，可直接与文字、列表项或标签页标题并排展示。

```tsx
export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-badge count={3}></web-ui-badge>
      <web-ui-badge count={128}></web-ui-badge>
      <web-ui-badge dot></web-ui-badge>
      <web-ui-badge count={0} show-zero></web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-badge :count="3"></web-ui-badge>
    <web-ui-badge :count="128"></web-ui-badge>
    <web-ui-badge dot></web-ui-badge>
    <web-ui-badge :count="0" show-zero></web-ui-badge>
  </div>
</template>
```

### 隐藏

设置 `badge-hidden` 可在保留原有 `count` 或 `dot` 状态的同时隐藏角标。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge count={5}>
        <web-ui-button variant="secondary">未读 5 条</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={5} badge-hidden>
        <web-ui-button variant="secondary">同样 5 条，角标隐藏</web-ui-button>
      </web-ui-badge>

      <web-ui-badge dot badge-hidden>
        <web-ui-button variant="secondary">dot 也一起隐藏</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge :count="5">
      <web-ui-button variant="secondary">未读 5 条</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="5" badge-hidden>
      <web-ui-button variant="secondary">同样 5 条，角标隐藏</web-ui-button>
    </web-ui-badge>

    <web-ui-badge dot badge-hidden>
      <web-ui-button variant="secondary">dot 也一起隐藏</web-ui-button>
    </web-ui-badge>
  </div>
</template>
```

### 受控计数

由页面状态驱动 `count`，数值超过上限时自动显示 `max+`，归零时自动隐藏角标。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [count, setCount] = useState(3)

  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-badge count={count}>
        <web-ui-button variant="secondary" onClick={() => setCount(value => value + 1)}>
          收件箱
        </web-ui-button>
      </web-ui-badge>

      <web-ui-button onClick={() => setCount(0)}>清空未读</web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">count={count}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-badge :count="count">
      <web-ui-button variant="secondary" @click="count += 1">收件箱</web-ui-button>
    </web-ui-badge>

    <web-ui-button @click="count = 0">清空未读</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">count={{ count }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const count = ref(3)
</script>
```

### 自定义尺寸

通过 `--wui-badge-size`（默认 `16px`）、`--wui-badge-font-size`（默认 `var(--wui-font-size-caption, 12px)`）和 `--wui-badge-font-scale`（默认 `0.85`）调整数字角标的尺寸、字号与文字缩放，通过 `--wui-badge-dot-size`（默认 `8px`）调整圆点的尺寸。

```tsx
export default function Demo() {
  return (
    <>
      <web-ui-badge
        count={8}
        style={{ '--wui-badge-size': '24px', '--wui-badge-font-size': '14px', '--wui-badge-font-scale': '1' }}
      >
        <web-ui-button>消息</web-ui-button>
      </web-ui-badge>
      <web-ui-badge dot style={{ '--wui-badge-dot-size': '12px' }}>
        <web-ui-button>提醒</web-ui-button>
      </web-ui-badge>
    </>
  )
}
```

```vue
<template>
  <web-ui-badge :count="8" style="--wui-badge-size: 24px; --wui-badge-font-size: 14px; --wui-badge-font-scale: 1"
    ><web-ui-button>消息</web-ui-button></web-ui-badge
  >
  <web-ui-badge dot style="--wui-badge-dot-size: 12px"><web-ui-button>提醒</web-ui-button></web-ui-badge>
</template>
```

## API

### 属性

| 名称           | 说明                                                                                                                                    | 类型                                                           | 默认值        |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------- |
| `count`        | 显示数字。                                                                                                                              | `number`                                                       | `0`           |
| `max`          | 数字上限，超过时显示 `max+`。                                                                                                           | `number`                                                       | `99`          |
| `dot`          | 点模式，只显示圆点不显示数字。                                                                                                          | `boolean`                                                      | `false`       |
| `show-zero`    | `count` 为 0 时也显示。                                                                                                                 | `boolean`                                                      | `false`       |
| `badge-hidden` | 完全隐藏 badge。                                                                                                                        | `boolean`                                                      | `false`       |
| `offset-x`     | 水平偏移（px）。                                                                                                                        | `number`                                                       | `0`           |
| `offset-y`     | 垂直偏移（px）。                                                                                                                        | `number`                                                       | `0`           |
| `aria-label`   | 徽标（`role="status"`）的无障碍名称；设置后 dot / count / show-zero 三种状态都用它（支持 `{count}` 占位）。未设置时回退到内置英文文案。 | `string \| null`                                               | `null`        |
| `placement`    | badge 位置：`top-right`（默认）、`top-left`、`bottom-right`、`bottom-left`。                                                            | `'top-right' \| 'top-left' \| 'bottom-right' \| 'bottom-left'` | `'top-right'` |

### Slot

| 名称      | 说明                                 |
| --------- | ------------------------------------ |
| `default` | 被装饰的内容，badge 叠加在它的一角。 |

### CSS 变量

| 名称                     | 说明                                                   | 默认值                               |
| ------------------------ | ------------------------------------------------------ | ------------------------------------ |
| `--wui-badge-bg`         | 徽标与圆点的背景色。                                   | `var(--wui-color-danger, #dc2626)`   |
| `--wui-badge-size`       | 数字徽标的最小宽与高度。                               | `16px`                               |
| `--wui-badge-font-size`  | 数字徽标的字号。                                       | `var(--wui-font-size-caption, 12px)` |
| `--wui-badge-font-scale` | 数字徽标内文字的视觉缩放系数（可绕过浏览器最小字号）。 | `0.85`                               |
| `--wui-badge-dot-size`   | `dot` 模式下圆点的直径。                               | `8px`                                |

## FAQ

### badge-hidden、dot、count 与 show-zero 的显示优先级是什么？

显示判定遵循固定优先级链：`badge-hidden` 最高，开启后完全不渲染角标；其次是 `dot`，开启后始终渲染圆点且不显示数字；最后才根据 `count > 0 || show-zero` 决定是否显示，内容为 `count > max ? 'max+' : count`。

### 无效的 count、max 或 placement 值如何处理？

`count` 与 `max` 收到非有限数（`NaN`、±Infinity）或非数值时会回退到各自的默认值 `0` 与 `99`；负数或超出 `Number.MAX_SAFE_INTEGER` 的值会被裁剪到有效区间内（例如 `count={-5}` 会落回 `0` 并隐藏角标）。`placement` 收到四个合法角位之外的值（含空字符串）时会规范回 `top-right`，并同步修正宿主 attribute。

### 为什么 default slot 里只放纯文本时角标会留在行内？

组件通过检测 `default` slot 中元素子节点的数量来判断是否启用角位定位，纯文本节点不计入元素子节点。需要给一段文字叠加角标时，请用 `<span>` 等元素包裹文字。

### 如何自定义角标颜色和屏幕阅读器播报文案？

角标配色由 CSS 变量控制，组件本身不提供颜色属性：背景优先取 `--wui-badge-bg`（默认回落 `--wui-color-danger`），文字取 `--wui-color-on-danger`，描边取 `--wui-color-page`，在对应作用域覆盖这些 token 即可。无障碍方面，角标渲染为 `role="status"` 活跃区域（`badge-hidden` 时不渲染），未设置 `aria-label` 时默认播报 `Unread`（`dot`）、`<count> unread messages`（`count > 0`）或 `No unread messages`（`show-zero`）；设置 `aria-label`（支持 `{count}` 占位符）后会统一覆盖这三种状态。
