# Radio Group

[English](./radio-group.md) | 简体中文

一组 `<web-ui-radio>` 的容器，统一管理单选状态、键盘导航以及组级表单提交与校验。

## 示例

### 单个 radio group

通过 `value` 控制整组选中项，并在 `input` 事件中更新。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [size, setSize] = useState('m')

  return (
    <web-ui-radio-group name="size" value={size} onInput={event => setSize(event.currentTarget.value)}>
      <web-ui-radio value="s">小</web-ui-radio>
      <web-ui-radio value="m">中</web-ui-radio>
      <web-ui-radio value="l">大</web-ui-radio>
    </web-ui-radio-group>
  )
}
```

```vue
<template>
  <web-ui-radio-group name="size" :value="size" @input="onInput">
    <web-ui-radio value="s">小</web-ui-radio>
    <web-ui-radio value="m">中</web-ui-radio>
    <web-ui-radio value="l">大</web-ui-radio>
  </web-ui-radio-group>
</template>

<script setup lang="ts">
import type { WebUiEvent, WebUiRadioGroup } from '@greypan/web-ui'
import { ref } from 'vue'

const size = ref('m')

function onInput(event: WebUiEvent<WebUiRadioGroup, 'input'>) {
  size.value = event.currentTarget.value
}
</script>
```

### 方向

通过 `direction` 切换成员的垂直（默认）或水平排列方向。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap gap-8">
      <div className="flex flex-col gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">direction: vertical（默认）</span>
        <web-ui-radio-group value="s">
          <web-ui-radio value="s">小</web-ui-radio>
          <web-ui-radio value="m">中</web-ui-radio>
        </web-ui-radio-group>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">direction: horizontal</span>
        <web-ui-radio-group direction="horizontal" value="s">
          <web-ui-radio value="s">小</web-ui-radio>
          <web-ui-radio value="m">中</web-ui-radio>
        </web-ui-radio-group>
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
      <web-ui-radio-group value="s">
        <web-ui-radio value="s">小</web-ui-radio>
        <web-ui-radio value="m">中</web-ui-radio>
      </web-ui-radio-group>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">direction: horizontal</span>
      <web-ui-radio-group direction="horizontal" value="s">
        <web-ui-radio value="s">小</web-ui-radio>
        <web-ui-radio value="m">中</web-ui-radio>
      </web-ui-radio-group>
    </div>
  </div>
</template>
```

### 成员间距

纵向间距由 `--wui-radio-group-vertical-gap` 控制（默认 `var(--wui-space-2)`，即 `8px`）；横向间距由 `--wui-radio-group-horizontal-gap` 控制（默认 `var(--wui-space-4)`，即 `16px`，大于圆点与 label 之间 `8px` 的内部间距，避免相邻项的圆点与文字归属混淆）。覆盖任一 token 即可调整对应方向的成员间距。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-6">
      <web-ui-radio-group direction="horizontal" value="s">
        <web-ui-radio value="s">小</web-ui-radio>
        <web-ui-radio value="m">中</web-ui-radio>
        <web-ui-radio value="l">大</web-ui-radio>
      </web-ui-radio-group>

      <web-ui-radio-group direction="horizontal" className="[--wui-radio-group-horizontal-gap:24px]" value="s">
        <web-ui-radio value="s">小</web-ui-radio>
        <web-ui-radio value="m">中</web-ui-radio>
        <web-ui-radio value="l">大</web-ui-radio>
      </web-ui-radio-group>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-6">
    <web-ui-radio-group direction="horizontal" value="s">
      <web-ui-radio value="s">小</web-ui-radio>
      <web-ui-radio value="m">中</web-ui-radio>
      <web-ui-radio value="l">大</web-ui-radio>
    </web-ui-radio-group>

    <web-ui-radio-group direction="horizontal" class="[--wui-radio-group-horizontal-gap:24px]" value="s">
      <web-ui-radio value="s">小</web-ui-radio>
      <web-ui-radio value="m">中</web-ui-radio>
      <web-ui-radio value="l">大</web-ui-radio>
    </web-ui-radio-group>
  </div>
</template>
```

### group 的禁用与必填状态

在 group 上设置 `disabled` 与 `required`，统一控制整组交互与表单必填校验。

```tsx
export default function Demo() {
  return (
    <web-ui-radio-group name="plan" value="basic" required disabled>
      <web-ui-radio value="basic">基础版</web-ui-radio>
      <web-ui-radio value="pro">专业版</web-ui-radio>
    </web-ui-radio-group>
  )
}
```

```vue
<template>
  <web-ui-radio-group name="plan" value="basic" required disabled>
    <web-ui-radio value="basic">基础版</web-ui-radio>
    <web-ui-radio value="pro">专业版</web-ui-radio>
  </web-ui-radio-group>
</template>
```

## API

### 属性

| 名称              | 说明                                                           | 类型                         | 默认值       |
| ----------------- | -------------------------------------------------------------- | ---------------------------- | ------------ |
| `name`            | 表单字段名。                                                   | `string`                     | `''`         |
| `disabled`        | 禁用整组并把禁用态下发给成员；组容器暴露 `aria-disabled`。     | `boolean`                    | `false`      |
| `required`        | 必填校验：组没有值时拦截原生提交；组容器暴露 `aria-required`。 | `boolean`                    | `false`      |
| `direction`       | 成员排列方向，也是组容器的 `aria-orientation`。                | `'horizontal' \| 'vertical'` | `'vertical'` |
| `value`           | 当前选中的值，也是成员选中态的唯一来源。                       | `string`                     | `''`         |
| `aria-label`      | 组的无障碍名称。                                               | `string \| null`             | `null`       |
| `aria-labelledby` | 引用提供组无障碍名称的元素 ID。                                | `string \| undefined`        | -            |

### 事件

| 名称     | 说明                                           |
| -------- | ---------------------------------------------- |
| `input`  | 选中变化时触发，`currentTarget.value` 是新值。 |
| `change` | 与 `input` 一起派发，语义上表示一次确认。      |

### Slot

| 名称      | 说明                           |
| --------- | ------------------------------ |
| `default` | 组内的 `<web-ui-radio>` 成员。 |

### CSS 自定义属性

| 名称                               | 说明                     | 默认值               |
| ---------------------------------- | ------------------------ | -------------------- |
| `--wui-radio-group-vertical-gap`   | 纵向排列时成员之间的间距 | `var(--wui-space-2)` |
| `--wui-radio-group-horizontal-gap` | 横向排列时成员之间的间距 | `var(--wui-space-4)` |

## FAQ

### radio-group 内的键盘导航规则是什么？

Tab 进入组时焦点落在已选中的成员（若尚无选中项则落在第一个启用成员），组内只有该成员参与 Tab 顺序。四个方向键均可在启用成员间循环移动焦点并立即选中（RTL 下左右翻转），`Home` 和 `End` 分别选中第一个和最后一个启用成员。

### 组内成员的 name、disabled 和 required 如何生效？

成员自己声明的 `name` 不参与表单提交，表单字段名取 group 上的 `name`。组级 `disabled` 提供可继承的有效禁用状态，不改写子项自身的 `disabled` 属性；`required` 在组无值时拦截原生表单提交。

### radio-group 暴露了哪些无障碍属性？

容器提供 `radiogroup` 语义，将 `direction` 同步为 `aria-orientation`（非法值回退为 `vertical`），并暴露 `aria-disabled` 与 `aria-required`。可通过 `aria-label` 或 `aria-labelledby` 设置组的无障碍名称。

### 成员间距 token 应该写在哪里？

将 `--wui-radio-group-vertical-gap`（纵向）或 `--wui-radio-group-horizontal-gap`（横向）写在 `web-ui-radio-group` 元素本身或同一 `<web-ui-theme>` 作用域内的祖先元素上；写在 theme 宿主之外的覆盖无法生效。纵向默认值经 `--wui-space-2`（`8px`）解析，横向默认值经 `--wui-space-4`（`16px`）解析。

```css
web-ui-radio-group {
  --wui-radio-group-vertical-gap: 16px;
}

web-ui-radio-group[direction='horizontal'] {
  --wui-radio-group-horizontal-gap: 20px;
}
```
