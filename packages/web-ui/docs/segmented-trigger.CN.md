# Segmented Trigger

[English](./segmented-trigger.md) | 简体中文

`<web-ui-segmented>` 内的单个分段按钮，用于展示默认插槽内容并对应一个 `value`。

## 示例

### 基础用法

在 `<web-ui-segmented>` 内放置带 `value` 属性的 `<web-ui-segmented-trigger>` 子项。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('day')

  return (
    <web-ui-segmented value={view} aria-label="时间粒度" onInput={event => setView(event.currentTarget.value)}>
      <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
    </web-ui-segmented>
  )
}
```

```vue
<template>
  <web-ui-segmented :value="view" aria-label="时间粒度" @input="view = $event.currentTarget.value">
    <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
    <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
    <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
  </web-ui-segmented>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const view = ref('day')
</script>
```

### 单项禁用

在单个 trigger 上设置 `disabled`，仅禁用该项而不影响其他选项。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('list')

  return (
    <web-ui-segmented value={view} aria-label="时间粒度" onInput={event => setView(event.currentTarget.value)}>
      <web-ui-segmented-trigger value="list">列表</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="grid" disabled>
        网格
      </web-ui-segmented-trigger>
    </web-ui-segmented>
  )
}
```

```vue
<template>
  <web-ui-segmented :value="view" aria-label="时间粒度" @input="view = $event.currentTarget.value">
    <web-ui-segmented-trigger value="list">列表</web-ui-segmented-trigger>
    <web-ui-segmented-trigger value="grid" disabled>网格</web-ui-segmented-trigger>
  </web-ui-segmented>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const view = ref('list')
</script>
```

## API

### 属性

| 名称         | 说明                                                                              | 类型             | 默认值  |
| ------------ | --------------------------------------------------------------------------------- | ---------------- | ------- |
| `value`      | 分段值。                                                                          | `string`         | `''`    |
| `checked`    | 当前是否选中；由父级 segmented 回写，单独设置不会通知父级。                       | `boolean`        | `false` |
| `disabled`   | 单独禁用该触发器。                                                                | `boolean`        | `false` |
| `aria-label` | 可访问名称；插槽中只有图标时必须提供，并转发到 shadow 内的 `role="option"` 元素。 | `string \| null` | `null`  |

### 事件

| 名称     | 说明                                                                                   |
| -------- | -------------------------------------------------------------------------------------- |
| `change` | 点击或 Enter / Space 激活未选中的触发器时派发；已是当前项时不派发。事件不带 `detail`。 |

### Slot

| 名称      | 说明                                                         |
| --------- | ------------------------------------------------------------ |
| `default` | 按钮内容；触发器没有标签属性，这段内容就是它的全部显示内容。 |

### CSS 自定义属性

| 名称                                    | 说明               | 默认值                           |
| --------------------------------------- | ------------------ | -------------------------------- |
| `--wui-segmented-trigger-px`            | 水平内边距         | `12px`                           |
| `--wui-segmented-trigger-bg-hover`      | 触发器悬停背景     | `--wui-color-state-layer-hover`  |
| `--wui-segmented-trigger-bg-active`     | 触发器按下背景     | `--wui-color-state-layer-active` |
| `--wui-segmented-trigger-color-checked` | 选中项触发器文字色 | `--wui-color-text`               |

## FAQ

### 在 web-ui-segmented 内外使用时，change 事件行为有何不同？

在 `<web-ui-segmented>` 内部，点击或按 Enter / Space 激活未选中的 trigger 会派发不冒泡的 `change` 事件给父级，由父级统一派发一次组级 `input` 与 `change`。脱离组后，`change` 才会冒泡并传出组件边界。

### segmented-trigger 会自己管理 checked 状态或表单提交吗？

不会。选中态由父级 `<web-ui-segmented>` 按 `value` 回写 `checked`（单独设置 `checked` 不会通知父级），表单提交也由父级统一负责。
