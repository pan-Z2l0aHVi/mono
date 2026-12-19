# MultiSelect 多选下拉

[English](./multi-select.md) | 简体中文

严格单行的多选下拉选择器，采用无边框极浅胶囊标签、浅强调色待删高亮态、自动 `+N` 折叠与可键盘操作的胶囊 Popover 及表单关联。

## 示例

### 基础用法

通过 `value` property（`string[]`）与 `change` 事件受控管理已选值；点击选项切换选中态且不关闭面板。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [frameworks, setFrameworks] = useState<string[]>(['vue', 'react'])

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-multi-select
        aria-label="前端框架"
        value={frameworks}
        placeholder="选择框架"
        clearable
        onChange={event => setFrameworks(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="svelte" label="Svelte"></web-ui-option>
        <web-ui-option value="solid" label="Solid"></web-ui-option>
      </web-ui-multi-select>
      <output className="text-sm text-(--wui-color-text-secondary)">
        已选：{frameworks.length ? frameworks.join(', ') : '（空）'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-multi-select
      aria-label="前端框架"
      :value="frameworks"
      placeholder="选择框架"
      clearable
      @change="frameworks = $event.currentTarget.value"
    >
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="svelte" label="Svelte"></web-ui-option>
      <web-ui-option value="solid" label="Solid"></web-ui-option>
    </web-ui-multi-select>
    <output class="text-sm text-(--wui-color-text-secondary)">
      已选：{{ frameworks.length ? frameworks.join(', ') : '（空）' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const frameworks = ref<string[]>(['vue', 'react'])
</script>
```

### 前缀图标复用与 +N 折叠

自动复用 `<web-ui-option>` 的 `slot="prefix"` 图标渲染在已选 Token 左侧（保证 `<web-ui-icon>` 与继承 `currentColor` 的内联 `<svg>` 跨 Shadow 正常渲染；外部 scoped/Tailwind class 不跨 Shadow 穿透，且原地改写已有 `<web-ui-icon>` 的 `.icon` property 不会自动触发 `slotchange`）。超出单行宽度的 Token 自动折叠为 `+N` 胶囊，悬停/点击/聚焦会弹出内置 Popover，以胶囊标签展示全部已选并支持直接点击 `×` 移除。

```tsx
import { lucideUser, lucidePalette, lucideCode } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [selected, setSelected] = useState<string[]>(['juan', 'design', 'eng'])

  return (
    <web-ui-multi-select
      aria-label="负责人"
      value={selected}
      max-tags={2}
      clearable
      onChange={event => setSelected(event.currentTarget.value)}
    >
      <web-ui-option value="juan" label="Juan Chavez">
        <web-ui-icon slot="prefix" icon={lucideUser}></web-ui-icon>
      </web-ui-option>
      <web-ui-option value="design" label="Design">
        <web-ui-icon slot="prefix" icon={lucidePalette}></web-ui-icon>
      </web-ui-option>
      <web-ui-option value="eng" label="Engineering">
        <web-ui-icon slot="prefix" icon={lucideCode}></web-ui-icon>
      </web-ui-option>
    </web-ui-multi-select>
  )
}
```

## API

### 属性（Properties / Attributes）

| Property           | Attribute         | 类型                                | 默认值           | 说明                                                                                                                                                  |
| ------------------ | ----------------- | ----------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`            | —（仅 property）  | `string[]`                          | `[]`             | 按选中顺序排列的已选值数组。getter 返回浅拷贝；setter 自动保序去重并对非数组防御为空数组。                                                            |
| `placeholder`      | `placeholder`     | `string`                            | `''`             | 未选中时的占位文本。                                                                                                                                  |
| `disabled`         | `disabled`        | `boolean`                           | `false`          | 禁用控件。                                                                                                                                            |
| `required`         | `required`        | `boolean`                           | `false`          | 表单必填校验（`value.length > 0`）。                                                                                                                  |
| `clearable`        | `clearable`       | `boolean`                           | `false`          | 显示右侧一键清除按钮。                                                                                                                                |
| `full`             | `full`            | `boolean`                           | `false`          | 宽度占满容器 `100%`。                                                                                                                                 |
| `variant`          | `variant`         | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`        | 表面样式变体。                                                                                                                                        |
| `maxTags`          | `max-tags`        | `number \| undefined`               | `undefined`      | 可见 Token 数量硬上限，超出自动折叠为 `+N`。                                                                                                          |
| `portal`           | `portal`          | `boolean`                           | `false`          | 将下拉面板挂载到 Portal（`+N` Popover 默认启用 Portal 以避免单行裁切）。                                                                              |
| `placement`        | `placement`       | `Placement`                         | `'bottom-start'` | 下拉浮层方位。                                                                                                                                        |
| `noScrollLock`     | `no-scroll-lock`  | `boolean`                           | `false`          | 打开时禁用页面滚动锁。                                                                                                                                |
| `overlayContainer` | —                 | `OverlayContainer`                  | `undefined`      | 自定义 Portal 挂载容器（元素或解析函数）。                                                                                                            |
| `trigger`          | `trigger`         | `string`                            | `'click'`        | 浮层触发手势（`click`、`hover`、`focus`、`none`）。                                                                                                   |
| `name`             | `name`            | `string`                            | `''`             | 表单字段名；每个已选值向 `FormData` 追加一条同名记录。                                                                                                |
| `open`             | `open`            | `boolean`                           | `false`          | 声明式展开状态（不派发 `open-change`）。                                                                                                              |
| `ariaLabel`        | `aria-label`      | `string \| null`                    | `null`           | 转发给 `role="combobox"` 触发器的无障碍名称。                                                                                                         |
| `ariaLabelledby`   | `aria-labelledby` | `string \| undefined`               | `undefined`      | 无障碍 `aria-labelledby` 引用 ID。                                                                                                                    |
| `ariaLabels`       | —                 | `TokenSelectionAriaLabels`          | `undefined`      | 覆盖内置英文无障碍文案（`clear`、`removeToken`、`tokenFocused`、`tokenAdded`、`tokenRemoved`、`tokensCleared`、`overflowTokens`、`selectedTokens`）。 |

### 事件（Events）

| 事件名        | Detail              | 说明                                                                 |
| ------------- | ------------------- | -------------------------------------------------------------------- |
| `input`       | —                   | 用户交互导致 `value` 变更时派发。                                    |
| `change`      | —                   | 用户交互导致 `value` 变更时派发。                                    |
| `open-change` | `{ open: boolean }` | 用户交互或调用 `show()`/`hide()`/`toggle()` 导致面板开合变化时派发。 |

### 方法（Methods）

| 方法     | 签名                                        | 说明                   |
| -------- | ------------------------------------------- | ---------------------- |
| `show`   | `(options?: { instant?: boolean }) => void` | 命令式打开下拉面板。   |
| `hide`   | `(options?: { instant?: boolean }) => void` | 命令式关闭下拉面板。   |
| `toggle` | `(options?: { instant?: boolean }) => void` | 切换下拉面板开合状态。 |

### CSS 自定义属性

| 名称                            | 说明                                   | 默认值                            |
| ------------------------------- | -------------------------------------- | --------------------------------- |
| `--wui-input-width`             | 控件宽度（`full` 属性生效时为 `100%`） | `240px`                           |
| `--wui-multi-select-max-width`  | 下拉框最大宽度                         | `500px`                           |
| `--wui-multi-select-max-height` | 下拉滚动区域最大高度                   | `280px`                           |
| `--wui-overlay-min-width`       | 下拉框最小宽度                         | `200px`                           |
| `--wui-multi-select-bg`         | 触发器背景色                           | 随变体                            |
| `--wui-multi-select-bg-hover`   | 触发器悬停背景                         | 随变体                            |
| `--wui-multi-select-bg-active`  | 触发器按下/打开背景                    | 随变体                            |
| `--wui-token-height`            | 已选胶囊与 `+N` 胶囊高度               | `24px`                            |
| `--wui-token-font-size`         | 已选胶囊与 `+N` 字号                   | `12px`                            |
| `--wui-token-gap`               | 胶囊间距                               | `var(--wui-space-1, 4px)`         |
| `--wui-token-bg`                | 常态胶囊与 `+N` 背景色                 | `7%` 文本色混色                   |
| `--wui-token-color`             | 常态胶囊文字颜色                       | `var(--wui-color-text)`           |
| `--wui-token-highlight-bg`      | 待删高亮态胶囊背景色                   | `16%` 强调色混色                  |
| `--wui-token-highlight-color`   | 待删高亮态胶囊文字与图标颜色           | `var(--wui-color-accent)`         |
| `--wui-token-overflow-color`    | `+N` 溢出徽章文字颜色                  | `var(--wui-color-text-secondary)` |
| `--wui-token-popover-max-width` | `+N` 胶囊弹窗列表最大宽度              | `min(85vw, 320px)`                |
