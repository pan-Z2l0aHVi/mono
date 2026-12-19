# Option

[English](./option.md) | 简体中文

用于 `<web-ui-select>`、`<web-ui-multi-select>`、`<web-ui-autocomplete>` 与 `<web-ui-combobox>` 的选项组件，支持 `prefix` 与 `suffix` 插槽。

## 示例

### 基础选项

通过 `value` 指定选中值、`label` 指定显示文本。

```tsx
export default function Demo() {
  return (
    <web-ui-select placeholder="请选择">
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="svelte" label="Svelte"></web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select placeholder="请选择">
    <web-ui-option value="vue" label="Vue"></web-ui-option>
    <web-ui-option value="react" label="React"></web-ui-option>
    <web-ui-option value="svelte" label="Svelte"></web-ui-option>
  </web-ui-select>
</template>
```

### 前缀和后缀图标

省略 `label` 时默认插槽作为显示文本，并可通过 `prefix` 或 `suffix` 放置图标。

```tsx
import { lucideImage, lucideStar } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-select placeholder="请选择">
      <web-ui-option value="photo">
        <web-ui-icon slot="prefix" size={14} icon={lucideImage}></web-ui-icon>
        照片
      </web-ui-option>
      <web-ui-option value="starred">
        <web-ui-icon slot="prefix" size={14} icon={lucideStar}></web-ui-icon>
        收藏
      </web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select placeholder="请选择">
    <web-ui-option value="photo">
      <web-ui-icon slot="prefix" :size="14" :icon="lucideImage"></web-ui-icon>
      照片
    </web-ui-option>
    <web-ui-option value="starred">
      <web-ui-icon slot="prefix" :size="14" :icon="lucideStar"></web-ui-icon>
      收藏
    </web-ui-option>
  </web-ui-select>
</template>

<script setup lang="ts">
import { lucideImage, lucideStar } from '@greypan/web-ui/icons'
</script>
```

### 禁用选项

通过 `disabled` 禁用选项，使其不可选中并在键盘导航时被跳过。

```tsx
export default function Demo() {
  return (
    <web-ui-select placeholder="请选择">
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="svelte" label="Svelte（暂不可用）" disabled></web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select placeholder="请选择">
    <web-ui-option value="vue" label="Vue"></web-ui-option>
    <web-ui-option value="svelte" label="Svelte（暂不可用）" disabled></web-ui-option>
  </web-ui-select>
</template>
```

### 自定义尺寸

通过 `--wui-option-height` 自定义选项高度。

```tsx
export default function Demo() {
  return (
    <web-ui-select placeholder="Choose" style={{ '--wui-option-height': '44px' }}>
      <web-ui-option value="one">One</web-ui-option>
      <web-ui-option value="two">Two</web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select placeholder="Choose" style="--wui-option-height: 44px"
    ><web-ui-option value="one">One</web-ui-option><web-ui-option value="two">Two</web-ui-option></web-ui-select
  >
</template>
```

## API

### 属性

| 名称       | 说明                                                 | 类型      | 默认值  |
| ---------- | ---------------------------------------------------- | --------- | ------- |
| `value`    | 选中时提交给容器的值。                               | `string`  | `''`    |
| `label`    | 显示文本；缺省时取默认插槽的文本内容。               | `string`  | `''`    |
| `disabled` | 禁用项：留在列表里但不可选中，键盘导航跳过它。       | `boolean` | `false` |
| `selected` | 选中态，由容器回写；写 `selected` 属性不会通知容器。 | `boolean` | `false` |

### Slot

| 名称      | 说明                                       |
| --------- | ------------------------------------------ |
| `prefix`  | 文本左侧的图标或标识。                     |
| `default` | 选项文本；`label` 为空时这段文本就是标签。 |
| `suffix`  | 文本右侧的图标或标识。                     |

### CSS 自定义属性

| 名称                         | 说明                        | 默认值  |
| ---------------------------- | --------------------------- | ------- |
| `--wui-option-check-display` | 选中勾选图标的 `display` 值 | `block` |

## FAQ

### web-ui-option 会直接派发事件或参与表单提交吗？

不会。选中事件与表单提交均由父级 `<web-ui-select>`、`<web-ui-multi-select>`、`<web-ui-autocomplete>` 或 `<web-ui-combobox>` 统一处理，选中态也由父容器通过 `selected` 回写；直接在 option 上设置 `selected` 不会通知父容器。

### 选项高度的 CSS 变量回退顺序是什么？

`--wui-option-height` 未设置时依次回退到 `--wui-menu-item-height`、`--wui-control-size`（默认 `36px`），可设置在父容器或单个 option 上。
