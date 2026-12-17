# Dropdown Item

[English](./dropdown-item.md) | 简体中文

用于 `<web-ui-dropdown>` 与 `<web-ui-context-menu>` 的菜单项，支持禁用状态、`prefix`/`suffix` 插槽与嵌套 submenu。

## 示例

### 基础菜单

菜单项作为宿主子元素渲染进 overlay panel，`disabled` 项留在列表中但无法选中。

```tsx
export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        操作
      </web-ui-button>
      <web-ui-dropdown-item value="edit">编辑</web-ui-dropdown-item>
      <web-ui-dropdown-item value="copy">复制</web-ui-dropdown-item>
      <web-ui-dropdown-item value="delete" disabled>
        删除
      </web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">操作</web-ui-button>
    <web-ui-dropdown-item value="edit">编辑</web-ui-dropdown-item>
    <web-ui-dropdown-item value="copy">复制</web-ui-dropdown-item>
    <web-ui-dropdown-item value="delete" disabled>删除</web-ui-dropdown-item>
  </web-ui-dropdown>
</template>
```

### 图标和快捷键

通过 `prefix` / `suffix` 插槽放置图标和快捷键文本，并用 `pl` 让纯文本项与带图标项左对齐。

```tsx
import { lucideCopy, lucideTrash2 } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        文件
      </web-ui-button>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideCopy}></web-ui-icon>复制
        <span slot="suffix" className="opacity-40">
          ⌘C
        </span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item disabled>
        <web-ui-icon slot="prefix" size={14} icon={lucideTrash2}></web-ui-icon>删除
      </web-ui-dropdown-item>
      <web-ui-dropdown-item pl="30px">重命名</web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">文件</web-ui-button>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideCopy"></web-ui-icon>复制
      <span slot="suffix" class="opacity-40">⌘C</span>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item disabled>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideTrash2"></web-ui-icon>删除
    </web-ui-dropdown-item>
    <web-ui-dropdown-item pl="30px">重命名</web-ui-dropdown-item>
  </web-ui-dropdown>
</template>

<script setup lang="ts">
import { lucideCopy, lucideTrash2 } from '@greypan/web-ui/icons'
</script>
```

### 含子菜单的选项

在菜单项上设置 `submenu` 并嵌套子项，即可展开下一级 submenu。

```tsx
export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        更多
      </web-ui-button>
      <web-ui-dropdown-item value="undo">撤销</web-ui-dropdown-item>
      <web-ui-dropdown-item submenu>
        导出为
        <web-ui-dropdown-item value="pdf">PDF</web-ui-dropdown-item>
        <web-ui-dropdown-item value="png">PNG</web-ui-dropdown-item>
      </web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">更多</web-ui-button>
    <web-ui-dropdown-item value="undo">撤销</web-ui-dropdown-item>
    <web-ui-dropdown-item submenu>
      导出为
      <web-ui-dropdown-item value="pdf">PDF</web-ui-dropdown-item>
      <web-ui-dropdown-item value="png">PNG</web-ui-dropdown-item>
    </web-ui-dropdown-item>
  </web-ui-dropdown>
</template>
```

### 自定义尺寸

在 dropdown 或单个菜单项上设置 `--wui-dropdown-item-height`，即可自定义菜单项高度。

```tsx
export default function Demo() {
  return (
    <web-ui-dropdown style={{ '--wui-dropdown-item-height': '44px' }}>
      <web-ui-button slot="trigger">Menu</web-ui-button>
      <web-ui-dropdown-item>Action</web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown style="--wui-dropdown-item-height: 44px"
    ><web-ui-button slot="trigger">Menu</web-ui-button
    ><web-ui-dropdown-item>Action</web-ui-dropdown-item></web-ui-dropdown
  >
</template>
```

## API

### 属性

| 名称       | 说明                                                                 | 类型      | 默认值  |
| ---------- | -------------------------------------------------------------------- | --------- | ------- |
| `disabled` | 禁用项：留在菜单里但不可选中，键盘导航与悬停跳过它。                 | `boolean` | `false` |
| `pl`       | 项的左内边距，写成 CSS 长度；用来对齐有 / 无 `prefix` 图标的两种项。 | `string`  | `''`    |
| `value`    | 项的标识，由调用方在原生 `click` 里读取；菜单自己不读取。            | `string`  | `''`    |
| `submenu`  | 作为子菜单入口：嵌套的菜单项成为下一级，右侧显示展开箭头。           | `boolean` | `false` |

### Slot

| 名称      | 说明                                                             |
| --------- | ---------------------------------------------------------------- |
| `prefix`  | 文本左侧的图标或标识。                                           |
| `default` | 项的文本；也是子菜单项的宿主位置。                               |
| `suffix`  | 文本右侧的快捷键提示等；`submenu` 为真时这个位置被展开箭头占用。 |

### 方法

| 名称          | 说明                                   |
| ------------- | -------------------------------------- |
| `focusItem()` | 聚焦菜单项；跨组件边界时焦点不会丢失。 |

## FAQ

### 如何处理点击并读取 value？

`<web-ui-dropdown-item>` 不派发自定义选中事件，菜单本身也不会读取 `value`。直接在菜单项上监听原生 `click` 事件并读取元素上的 `value`（或文本内容）。

### 菜单项高度的 CSS 变量回退顺序是什么？

`--wui-dropdown-item-height` 未设置时依次回退到 `--wui-menu-item-height` 和 `--wui-control-size`（默认 `36px`）。设在 dropdown 宿主上会作用于全部菜单项，也可设在单个菜单项上单独覆盖。

### 启用 submenu 时 suffix 插槽会怎样？

设置 `submenu` 后，菜单项右侧位置会被展开箭头占用，替代原本 `suffix` 插槽的位置。
