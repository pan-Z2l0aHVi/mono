# MultiSelect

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
      <web-ui-multi-select aria-label="禁用示例" placeholder="禁用状态" disabled>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-multi-select>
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
    <web-ui-multi-select aria-label="禁用示例" placeholder="禁用状态" disabled>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-multi-select>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const frameworks = ref<string[]>(['vue', 'react'])
</script>
```

### 前缀图标复用与 +N 折叠

自动复用 `<web-ui-option>` 的 `slot="prefix"` 图标渲染在已选 Token 左侧（保证 `<web-ui-icon>` 与继承 `currentColor` 的内联 `<svg>` 跨 Shadow 正常渲染；外部 scoped/Tailwind class 不跨 Shadow 穿透，且原地改写已有 `<web-ui-icon>` 的 `.icon` property 不会自动触发 `slotchange`）。超出单行宽度的 Token 自动折叠为 `+N` 胶囊，悬停、点击或聚焦后按 `Enter` / `Space` / `ArrowDown` 会弹出内置 Popover，以胶囊标签展示全部已选并支持直接点击 `×` 移除。

```tsx
import { lucideCode, lucidePalette, lucideUser } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [selected, setSelected] = useState<string[]>(['juan', 'design', 'eng'])

  return (
    <web-ui-multi-select
      aria-label="负责人"
      className="[--wui-input-width:260px]"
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

```vue
<template>
  <web-ui-multi-select
    aria-label="负责人"
    class="[--wui-input-width:260px]"
    :value="selected"
    :max-tags="2"
    clearable
    @change="selected = $event.currentTarget.value"
  >
    <web-ui-option value="juan" label="Juan Chavez">
      <web-ui-icon slot="prefix" :icon="lucideUser"></web-ui-icon>
    </web-ui-option>
    <web-ui-option value="design" label="Design">
      <web-ui-icon slot="prefix" :icon="lucidePalette"></web-ui-icon>
    </web-ui-option>
    <web-ui-option value="eng" label="Engineering">
      <web-ui-icon slot="prefix" :icon="lucideCode"></web-ui-icon>
    </web-ui-option>
  </web-ui-multi-select>
</template>

<script setup lang="ts">
import { lucideCode, lucidePalette, lucideUser } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const selected = ref<string[]>(['juan', 'design', 'eng'])
</script>
```

### 表面变体

提供 `glass`（默认）、`secondary` 与 `ghost` 三种表面变体，与其余表单控件保持一致。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [glassVal, setGlassVal] = useState<string[]>(['vue'])
  const [secondaryVal, setSecondaryVal] = useState<string[]>(['react'])
  const [ghostVal, setGhostVal] = useState<string[]>(['lit'])

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-multi-select
        aria-label="玻璃变体"
        value={glassVal}
        onChange={event => setGlassVal(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="lit" label="Lit"></web-ui-option>
      </web-ui-multi-select>
      <web-ui-multi-select
        aria-label="次要变体"
        variant="secondary"
        value={secondaryVal}
        onChange={event => setSecondaryVal(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="lit" label="Lit"></web-ui-option>
      </web-ui-multi-select>
      <web-ui-multi-select
        aria-label="幽灵变体"
        variant="ghost"
        value={ghostVal}
        onChange={event => setGhostVal(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="lit" label="Lit"></web-ui-option>
      </web-ui-multi-select>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-multi-select aria-label="玻璃变体" :value="glassVal" @change="glassVal = $event.currentTarget.value">
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="lit" label="Lit"></web-ui-option>
    </web-ui-multi-select>
    <web-ui-multi-select
      aria-label="次要变体"
      variant="secondary"
      :value="secondaryVal"
      @change="secondaryVal = $event.currentTarget.value"
    >
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="lit" label="Lit"></web-ui-option>
    </web-ui-multi-select>
    <web-ui-multi-select
      aria-label="幽灵变体"
      variant="ghost"
      :value="ghostVal"
      @change="ghostVal = $event.currentTarget.value"
    >
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="lit" label="Lit"></web-ui-option>
    </web-ui-multi-select>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const glassVal = ref<string[]>(['vue'])
const secondaryVal = ref<string[]>(['react'])
const ghostVal = ref<string[]>(['lit'])
</script>
```

### 自定义胶囊样式

在宿主上覆写 `--wui-token-*` CSS 自定义属性即可按需调整胶囊视觉，并会自动透传至 Portal 渲染的 `+N` 弹出层。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [tags, setTags] = useState<string[]>(['design', 'frontend', 'a11y'])

  return (
    <web-ui-multi-select
      aria-label="自定义胶囊样式"
      className="[--wui-input-width:260px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
      value={tags}
      max-tags={2}
      clearable
      onChange={event => setTags(event.currentTarget.value)}
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
    </web-ui-multi-select>
  )
}
```

```vue
<template>
  <web-ui-multi-select
    aria-label="自定义胶囊样式"
    class="[--wui-input-width:260px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
    :value="tags"
    :max-tags="2"
    clearable
    @change="tags = $event.currentTarget.value"
  >
    <web-ui-option value="design" label="Design"></web-ui-option>
    <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
  </web-ui-multi-select>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const tags = ref<string[]>(['design', 'frontend', 'a11y'])
</script>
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
| `showDelay`        | `show-delay`      | `number`                            | `200`            | 悬停/聚焦展开延时（毫秒，范围 `0`–`5000`）。                                                                                                          |
| `hideDelay`        | `hide-delay`      | `number`                            | `100`            | 悬停/聚焦收起延时（毫秒，范围 `0`–`5000`）。                                                                                                          |
| `open`             | `open`            | `boolean`                           | `false`          | 声明式展开状态（不派发 `open-change`）。                                                                                                              |
| `isOpen`           | —（只读）         | `boolean`                           | `false`          | 当前下拉浮层是否处于打开状态。                                                                                                                        |
| `ariaLabel`        | `aria-label`      | `string \| null`                    | `null`           | 转发给 `role="combobox"` 触发器的无障碍名称。                                                                                                         |
| `ariaLabelledby`   | `aria-labelledby` | `string \| undefined`               | `undefined`      | 无障碍 `aria-labelledby` 引用 ID。                                                                                                                    |
| `ariaLabels`       | —                 | `TokenSelectionAriaLabels`          | `undefined`      | 覆盖内置英文无障碍文案（`clear`、`removeToken`、`tokenFocused`、`tokenAdded`、`tokenRemoved`、`tokensCleared`、`overflowTokens`、`selectedTokens`）。 |

### 事件（Events）

| 事件名        | React 19 绑定名 | Detail              | 说明                                                                 |
| ------------- | --------------- | ------------------- | -------------------------------------------------------------------- |
| `input`       | `onInput`       | —                   | 用户交互导致 `value` 变更时派发。                                    |
| `change`      | `onChange`      | —                   | 用户交互导致 `value` 变更时派发。                                    |
| `open-change` | `onopen-change` | `{ open: boolean }` | 用户交互或调用 `show()`/`hide()`/`toggle()` 导致面板开合变化时派发。 |

### 方法（Methods）

| 方法     | 签名                                        | 说明                                      |
| -------- | ------------------------------------------- | ----------------------------------------- |
| `show`   | `(options?: { instant?: boolean }) => void` | 命令式打开下拉面板。                      |
| `hide`   | `(options?: { instant?: boolean }) => void` | 命令式关闭下拉面板。                      |
| `toggle` | `(options?: { instant?: boolean }) => void` | 切换下拉面板开合状态。                    |
| `focus`  | `(options?: FocusOptions) => void`          | 将焦点移至内部 `role="combobox"` 触发器。 |
| `blur`   | `() => void`                                | 使内部触发器失焦。                        |

### Slot

| 名称      | 说明                                                                        |
| --------- | --------------------------------------------------------------------------- |
| `default` | 选项列表（`<web-ui-option>`），其 `prefix` 图标会自动同步展示在已选胶囊中。 |

### CSS 自定义属性

| 名称                            | 说明                                   | 默认值                            |
| ------------------------------- | -------------------------------------- | --------------------------------- |
| `--wui-input-width`             | 控件宽度（`full` 属性生效时为 `100%`） | `200px`                           |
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
| `--wui-input-clear-color`       | 清空按钮图标颜色                       | `var(--wui-color-text-tertiary)`  |
| `--wui-input-clear-size`        | 清空按钮图标尺寸                       | `20px`                            |

### 行为说明

- **键盘导航**：使用 `ArrowDown` / `ArrowUp`（以及 `Home` / `End` 与字符前缀检索）在选项间移动，按 `Enter` / `Space` 切换选中并保持下拉面板打开；使用 `ArrowLeft` / `ArrowRight` 在可见行内胶囊间移动游标。
- **两段式删除与 Escape 拦截**：按一次 `Backspace` 会先将末尾胶囊标为待删高亮，再按一次 `Backspace`（或在高亮态按 `Delete`）才执行删除；在待删高亮态按 `Escape` 仅取消高亮并拦截事件传播，不会误关外层 Dialog / Drawer。
- **`+N` 溢出弹窗**：通过 `Tab` 聚焦 `+N` 按钮（或点击/悬停）后按 `Enter`、`Space` 或 `ArrowDown` 可打开 Portal 弹窗浏览全部已选项，支持方向键漫游与键盘删除。
- **表单重置**：调用 `form.reset()` 会将 `value` 清空为 `[]` 并重置校验状态。

## FAQ

### 为什么 `value` 只支持 property 而没有对应的 HTML attribute？

`value` 为 `string[]` 数组，通过 HTML attribute 传数组需要额外序列化约定；请在 JS/TS 中设置 `el.value = [...]`，或在 React 19 中写 `value={...}`、Vue 中写 `:value="..."`。

### 开启 `portal` 后动态修改宿主 CSS 变量为什么没有立刻生效？

开启 `portal` 时，浮层在创建或打开阶段会从宿主读取相关 CSS 自定义属性；动态修改宿主变量后重新打开下拉面板即可生效。
