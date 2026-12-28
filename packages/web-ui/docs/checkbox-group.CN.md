# Checkbox Group

[English](./checkbox-group.md) | 简体中文

管理一组 `<web-ui-checkbox>`，将选中状态收敛为 `string[]` 并统一处理事件、排列方向与组级表单控制。

## 示例

### Checkbox group

将 `value` 绑定为 `string[]` 并监听 `input`（或 `change`），即可同步管理子项 `<web-ui-checkbox>` 的选中状态。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [picked, setPicked] = useState(['banana'])

  return (
    <web-ui-checkbox-group name="fruit" value={picked} onInput={event => setPicked(event.currentTarget.value)}>
      <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
      <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
    </web-ui-checkbox-group>
  )
}
```

```vue
<template>
  <web-ui-checkbox-group name="fruit" :value="picked" @input="onInput">
    <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
    <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
    <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
  </web-ui-checkbox-group>
</template>

<script setup lang="ts">
import type { WebUiCheckboxGroup, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const picked = ref(['banana'])

function onInput(event: WebUiEvent<WebUiCheckboxGroup, 'input'>) {
  picked.value = event.currentTarget.value
}
</script>
```

### 方向

使用 `direction` 切换成员的垂直（默认）或水平排列。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap gap-8">
      <div className="flex flex-col gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">direction: vertical（默认）</span>
        <web-ui-checkbox-group value={['apple']}>
          <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
          <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
        </web-ui-checkbox-group>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">direction: horizontal</span>
        <web-ui-checkbox-group direction="horizontal" value={['apple']}>
          <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
          <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
        </web-ui-checkbox-group>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-8">
    <div class="flex flex-col gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">direction: vertical（默认）</span>
      <web-ui-checkbox-group :value="['apple']">
        <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
        <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      </web-ui-checkbox-group>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">direction: horizontal</span>
      <web-ui-checkbox-group direction="horizontal" :value="['apple']">
        <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
        <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      </web-ui-checkbox-group>
    </div>
  </div>
</template>
```

### 成员间距

纵向间距由 `--wui-checkbox-group-vertical-gap` 控制（默认 `var(--wui-space-2)`，即 `8px`）；横向间距由 `--wui-checkbox-group-horizontal-gap` 控制（默认 `var(--wui-space-4)`，即 `16px`，大于框与 label 之间 `8px` 的内部间距，避免相邻项的框与文字归属混淆）。覆盖任一 token 即可调整对应方向的成员间距。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-6">
      <web-ui-checkbox-group direction="horizontal" value={['apple']}>
        <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
        <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
        <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
      </web-ui-checkbox-group>

      <web-ui-checkbox-group
        direction="horizontal"
        className="[--wui-checkbox-group-horizontal-gap:24px]"
        value={['apple']}
      >
        <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
        <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
        <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
      </web-ui-checkbox-group>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-6">
    <web-ui-checkbox-group direction="horizontal" :value="['apple']">
      <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
      <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
    </web-ui-checkbox-group>

    <web-ui-checkbox-group direction="horizontal" class="[--wui-checkbox-group-horizontal-gap:24px]" :value="['apple']">
      <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
      <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
    </web-ui-checkbox-group>
  </div>
</template>
```

### group 的禁用与必填状态

设置 `disabled` 可整组禁用所有成员，设置 `required` 可在未选择任何项时拦截原生表单提交。

```tsx
export default function Demo() {
  return (
    <web-ui-checkbox-group name="toppings" value={['cheese']} required disabled>
      <web-ui-checkbox value="cheese">芝士</web-ui-checkbox>
      <web-ui-checkbox value="bacon">培根</web-ui-checkbox>
    </web-ui-checkbox-group>
  )
}
```

```vue
<template>
  <web-ui-checkbox-group name="toppings" :value="['cheese']" required disabled>
    <web-ui-checkbox value="cheese">芝士</web-ui-checkbox>
    <web-ui-checkbox value="bacon">培根</web-ui-checkbox>
  </web-ui-checkbox-group>
</template>
```

## API

### 属性

| 名称              | 说明                                                         | 类型                         | 默认值       |
| ----------------- | ------------------------------------------------------------ | ---------------------------- | ------------ |
| `name`            | 表单字段名，每个选中项各占一个同名字段。                     | `string`                     | `''`         |
| `disabled`        | 禁用整组，并把禁用态下发给成员；组容器暴露 `aria-disabled`。 | `boolean`                    | `false`      |
| `required`        | 必填校验：组为空时拦截原生提交。                             | `boolean`                    | `false`      |
| `direction`       | 成员排列方向。                                               | `'horizontal' \| 'vertical'` | `'vertical'` |
| `value`           | 当前选中的值集合。                                           | `string[]`                   | `[]`         |
| `aria-label`      | 组容器的可访问名称。                                         | `string \| null`             | `null`       |
| `aria-labelledby` | 提供组容器可访问名称的元素 ID。                              | `string \| undefined`        | —            |

### 事件

| 名称     | 说明                                                   |
| -------- | ------------------------------------------------------ |
| `input`  | 选中集合变化时触发，`currentTarget.value` 是新的数组。 |
| `change` | 与 `input` 一起派发，语义上表示一次确认。              |

### Slot

| 名称      | 说明                              |
| --------- | --------------------------------- |
| `default` | 组内的 `<web-ui-checkbox>` 成员。 |

### CSS 自定义属性

| 名称                                  | 说明                     | 默认值               |
| ------------------------------------- | ------------------------ | -------------------- |
| `--wui-checkbox-group-vertical-gap`   | 纵向排列时成员之间的间距 | `var(--wui-space-2)` |
| `--wui-checkbox-group-horizontal-gap` | 横向排列时成员之间的间距 | `var(--wui-space-4)` |

## FAQ

### HTML 属性 value 与 JS 属性 value 有什么区别？

以 HTML attribute 形式传入时，`value` 接受逗号分隔的字符串（如 `value="apple,cherry"`）；在 JS 中读取 `element.value`（包括 `input` / `change` 回调里的 `event.currentTarget.value`）时始终返回 `string[]`。

### 组级 disabled 与非法 direction 值如何生效？

在 `<web-ui-checkbox-group>` 上设置 `disabled` 会通过继承的有效禁用态禁用所有子复选框，不会改写子项自身的 `disabled` 属性。`direction` 传入 `horizontal` 或 `vertical` 之外的值时会回退为 `vertical`。

### 应该在哪里设置成员间距 token 才能生效？

请将 `--wui-checkbox-group-vertical-gap`（纵向）或 `--wui-checkbox-group-horizontal-gap`（横向）写在 `<web-ui-checkbox-group>` 自身，或同一个 `<web-ui-theme>` 作用域内的祖先元素上；写在 `<web-ui-theme>` 之外的覆盖不会传递到组内：

```css
web-ui-checkbox-group {
  --wui-checkbox-group-vertical-gap: 16px;
}

web-ui-checkbox-group[direction='horizontal'] {
  --wui-checkbox-group-horizontal-gap: 20px;
}
```
