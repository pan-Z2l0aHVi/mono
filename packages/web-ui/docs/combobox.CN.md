# Combobox 多选组合框

[English](./combobox.md) | 简体中文

参考 Apple HIG Token Fields 设计的单行可输入多选补全组件，支持无边框极浅内联 Token、浅强调色待删高亮、`Backspace` 两段式删除、自动 `+N` 胶囊 Popover、`filter-selected` 与 `allow-custom-value`。

## 示例

### 基础用法（Token Field）

已选值（`value: string[]`）与过滤输入文本（`inputValue: string`）完全解耦：`input`/`change` 仅在 `value` 实质变化时派发；键入过滤文本统一派发 `input-value-change`（React 19 绑定名为 `oninput-value-change`）。

```tsx
import { lucideSearch, lucideUser } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [selected, setSelected] = useState<string[]>(['juan'])
  const [query, setQuery] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-combobox
        aria-label="搜索成员或标签"
        className="[--wui-input-width:280px]"
        value={selected}
        input-value={query}
        placeholder="搜索或输入新标签..."
        clearable
        allow-custom-value
        onChange={event => setSelected(event.currentTarget.value)}
        oninput-value-change={event => setQuery(event.detail.value)}
      >
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
        <web-ui-option value="juan" label="Juan Chavez">
          <web-ui-icon slot="prefix" icon={lucideUser}></web-ui-icon>
        </web-ui-option>
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="eng" label="Engineering"></web-ui-option>
      </web-ui-combobox>
      <output className="text-sm text-(--wui-color-text-secondary)">
        已选：{selected.join(', ') || '（空）'} · 输入：{query || '（空）'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-combobox
      aria-label="搜索成员或标签"
      class="[--wui-input-width:280px]"
      :value="selected"
      :input-value="query"
      placeholder="搜索或输入新标签..."
      clearable
      allow-custom-value
      @change="selected = $event.currentTarget.value"
      @input-value-change="query = $event.detail.value"
    >
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
      <web-ui-option value="juan" label="Juan Chavez">
        <web-ui-icon slot="prefix" :icon="lucideUser"></web-ui-icon>
      </web-ui-option>
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="eng" label="Engineering"></web-ui-option>
    </web-ui-combobox>
    <output class="text-sm text-(--wui-color-text-secondary)">
      已选：{{ selected.join(', ') || '（空）' }} · 输入：{{ query || '（空）' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch, lucideUser } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const selected = ref<string[]>(['juan'])
const query = ref('')
</script>
```

### 隐藏已选项

开启 `filter-selected` 后，下拉列表仅展示尚未选中的候选项。当所有匹配候选项均已选中且无可见内容时，下拉面板会自动收起（属预期行为）。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [tags, setTags] = useState<string[]>(['design'])

  return (
    <web-ui-combobox
      aria-label="标签"
      className="[--wui-input-width:260px]"
      value={tags}
      filter-selected
      clearable
      onChange={event => setTags(event.currentTarget.value)}
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
    </web-ui-combobox>
  )
}
```

```vue
<template>
  <web-ui-combobox
    aria-label="标签"
    class="[--wui-input-width:260px]"
    :value="tags"
    filter-selected
    clearable
    @change="tags = $event.currentTarget.value"
  >
    <web-ui-option value="design" label="Design"></web-ui-option>
    <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
  </web-ui-combobox>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const tags = ref<string[]>(['design'])
</script>
```

### 表面变体、只读与禁用

支持 `glass`（默认）、`secondary`、`ghost` 表面变体，以及 `readonly`（隐藏清除与 `×` 按钮且禁止增删）和 `disabled` 状态。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [secondaryVal, setSecondaryVal] = useState<string[]>(['design'])
  const [ghostVal, setGhostVal] = useState<string[]>(['frontend'])

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-combobox
        aria-label="次要变体"
        variant="secondary"
        value={secondaryVal}
        onChange={event => setSecondaryVal(event.currentTarget.value)}
      >
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox
        aria-label="幽灵变体"
        variant="ghost"
        value={ghostVal}
        onChange={event => setGhostVal(event.currentTarget.value)}
      >
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox aria-label="只读示例" value={['design', 'frontend']} readonly>
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox aria-label="禁用示例" value={['design']} disabled>
        <web-ui-option value="design" label="Design"></web-ui-option>
      </web-ui-combobox>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-combobox
      aria-label="次要变体"
      variant="secondary"
      :value="secondaryVal"
      @change="secondaryVal = $event.currentTarget.value"
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox
      aria-label="幽灵变体"
      variant="ghost"
      :value="ghostVal"
      @change="ghostVal = $event.currentTarget.value"
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox aria-label="只读示例" :value="['design', 'frontend']" readonly>
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox aria-label="禁用示例" :value="['design']" disabled>
      <web-ui-option value="design" label="Design"></web-ui-option>
    </web-ui-combobox>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const secondaryVal = ref<string[]>(['design'])
const ghostVal = ref<string[]>(['frontend'])
</script>
```

### +N 折叠与自定义胶囊样式

通过 `max-tags` 控制可见胶囊上限，并在宿主上覆写 `--wui-token-*` 自定义胶囊视觉；变量会自动透传至 Portal 渲染的 `+N` 胶囊弹出层。

```tsx
import { lucideCode, lucidePalette, lucideUser } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [members, setMembers] = useState<string[]>(['juan', 'design', 'eng'])

  return (
    <web-ui-combobox
      aria-label="项目成员"
      className="[--wui-input-width:280px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
      value={members}
      max-tags={1}
      clearable
      onChange={event => setMembers(event.currentTarget.value)}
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
    </web-ui-combobox>
  )
}
```

```vue
<template>
  <web-ui-combobox
    aria-label="项目成员"
    class="[--wui-input-width:280px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
    :value="members"
    :max-tags="1"
    clearable
    @change="members = $event.currentTarget.value"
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
  </web-ui-combobox>
</template>

<script setup lang="ts">
import { lucideCode, lucidePalette, lucideUser } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const members = ref<string[]>(['juan', 'design', 'eng'])
</script>
```

## API

### 属性（Properties / Attributes）

| Property           | Attribute            | 类型                                | 默认值           | 说明                                                                                                                                                  |
| ------------------ | -------------------- | ----------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`            | —（仅 property）     | `string[]`                          | `[]`             | 按选中顺序排列的已选值数组。getter 返回浅拷贝；setter 自动保序去重并对非数组防御为空数组。                                                            |
| `inputValue`       | `input-value`        | `string`                            | `''`             | 内联 `<input>` 的当前过滤/搜索文本。                                                                                                                  |
| `placeholder`      | `placeholder`        | `string`                            | `''`             | 未选中时的占位文本。                                                                                                                                  |
| `filter`           | `filter`             | `'none' \| 'prefix' \| 'contains'`  | `'contains'`     | 前端过滤模式。                                                                                                                                        |
| `filterSelected`   | `filter-selected`    | `boolean`                           | `false`          | 隐藏下拉列表中的已选项（无可见候选时面板自动收起）。                                                                                                  |
| `allowCustomValue` | `allow-custom-value` | `boolean`                           | `false`          | 允许按 `Enter` 将非空 `trim()` 输入转为自定义 Token（IME 组合态自动忽略）。                                                                           |
| `disabled`         | `disabled`           | `boolean`                           | `false`          | 禁用控件。                                                                                                                                            |
| `readonly`         | `readonly`           | `boolean`                           | `false`          | 阻止展开与任何增删/清空操作，隐藏 `clearable` 与 Token `×`。                                                                                          |
| `required`         | `required`           | `boolean`                           | `false`          | 表单必填校验（`readonly` / `disabled` 视为通过）。                                                                                                    |
| `clearable`        | `clearable`          | `boolean`                           | `false`          | 点击同时清空 `value` 与 `inputValue`。                                                                                                                |
| `full`             | `full`               | `boolean`                           | `false`          | 宽度占满容器 `100%`。                                                                                                                                 |
| `variant`          | `variant`            | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`        | 表面样式变体。                                                                                                                                        |
| `maxTags`          | `max-tags`           | `number \| undefined`               | `undefined`      | 可见 Token 数量硬上限，超出自动折叠为 `+N`。                                                                                                          |
| `portal`           | `portal`             | `boolean`                           | `false`          | 将下拉面板挂载到 Portal（`+N` Popover 默认启用 Portal 以避免单行裁切）。                                                                              |
| `placement`        | `placement`          | `Placement`                         | `'bottom-start'` | 下拉浮层方位。                                                                                                                                        |
| `noScrollLock`     | `no-scroll-lock`     | `boolean`                           | `false`          | 打开时禁用页面滚动锁。                                                                                                                                |
| `overlayContainer` | —                    | `OverlayContainer`                  | `undefined`      | 自定义 Portal 挂载容器（元素或解析函数）。                                                                                                            |
| `trigger`          | `trigger`            | `string`                            | `'click'`        | 浮层触发手势（`click`、`hover`、`focus`、`none`）。                                                                                                   |
| `name`             | `name`               | `string`                            | `''`             | 表单字段名；每个已选值向 `FormData` 追加一条同名记录。                                                                                                |
| `showDelay`        | `show-delay`         | `number`                            | `200`            | 悬停/聚焦展开延时（毫秒，范围 `0`–`5000`）。                                                                                                          |
| `hideDelay`        | `hide-delay`         | `number`                            | `100`            | 悬停/聚焦收起延时（毫秒，范围 `0`–`5000`）。                                                                                                          |
| `open`             | `open`               | `boolean`                           | `false`          | 声明式展开状态（不派发 `open-change`）。                                                                                                              |
| `isOpen`           | —（只读）            | `boolean`                           | `false`          | 当前下拉浮层是否处于打开状态。                                                                                                                        |
| `ariaLabel`        | `aria-label`         | `string \| null`                    | `null`           | 转发给 `<input role="combobox">` 的无障碍名称。                                                                                                       |
| `ariaLabelledby`   | `aria-labelledby`    | `string \| undefined`               | `undefined`      | 无障碍 `aria-labelledby` 引用 ID。                                                                                                                    |
| `ariaLabels`       | —                    | `TokenSelectionAriaLabels`          | `undefined`      | 覆盖内置英文无障碍文案（`clear`、`removeToken`、`tokenFocused`、`tokenAdded`、`tokenRemoved`、`tokensCleared`、`overflowTokens`、`selectedTokens`）。 |

### 事件（Events）

| 事件名               | React 19 绑定名        | Detail              | 说明                                                       |
| -------------------- | ---------------------- | ------------------- | ---------------------------------------------------------- |
| `input`              | `onInput`              | —                   | 仅在用户交互导致 `value: string[]` 变更时派发。            |
| `change`             | `onChange`             | —                   | 仅在用户交互导致 `value: string[]` 变更时派发。            |
| `input-value-change` | `oninput-value-change` | `{ value: string }` | 键入过滤文本变化，或选中/创建/清空导致非空输入变空时派发。 |
| `open-change`        | `onopen-change`        | `{ open: boolean }` | 下拉面板开合状态变化时派发。                               |

### 方法（Methods）

| 方法     | 签名                                        | 说明                                       |
| -------- | ------------------------------------------- | ------------------------------------------ |
| `show`   | `(options?: { instant?: boolean }) => void` | 命令式打开下拉面板。                       |
| `hide`   | `(options?: { instant?: boolean }) => void` | 命令式关闭下拉面板。                       |
| `toggle` | `(options?: { instant?: boolean }) => void` | 切换下拉面板开合状态。                     |
| `focus`  | `(options?: FocusOptions) => void`          | 将焦点移至内部 `<input role="combobox">`。 |
| `blur`   | `() => void`                                | 使内部输入框失焦。                         |

### Slot

| 名称      | 说明                                                                        |
| --------- | --------------------------------------------------------------------------- |
| `default` | 选项列表（`<web-ui-option>`），其 `prefix` 图标会自动同步展示在已选胶囊中。 |
| `prefix`  | 胶囊与输入框左侧的前置图标或内容。                                          |
| `suffix`  | 清空按钮右侧的后置图标或内容。                                              |

### CSS 自定义属性

| 名称                            | 说明                                   | 默认值                            |
| ------------------------------- | -------------------------------------- | --------------------------------- |
| `--wui-input-width`             | 控件宽度（`full` 属性生效时为 `100%`） | `200px`                           |
| `--wui-combobox-max-width`      | 下拉框最大宽度                         | `500px`                           |
| `--wui-combobox-max-height`     | 下拉滚动区域最大高度                   | `280px`                           |
| `--wui-overlay-min-width`       | 下拉框最小宽度                         | `200px`                           |
| `--wui-combobox-bg`             | 输入框背景色                           | 随变体                            |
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
| `--wui-color-caret`             | 内联输入框文本光标颜色                 | `var(--wui-color-accent)`         |

### 行为说明

- **`Enter` 判定优先级与输入法**：IME 组合态（`isComposing` / `keyCode === 229`）下按 `Enter` 会被忽略；非组合态按以下顺序判定：（1）当前高亮候选选项 →（2）与可用选项 `label` 精确匹配 →（3）开启 `allow-custom-value` 且去空格后非空时新建自定义 Token →（4）过滤后仅剩唯一可用候选。
- **胶囊游标、两段式删除与 Escape 拦截**：输入框为空或光标在首位时，可用 `ArrowLeft` / `ArrowRight` 在可见行内胶囊间移动，两段式 `Backspace`（或高亮态 `Delete`）删除胶囊；`+N` 溢出弹窗可通过 `Tab` 聚焦 `+N` 按钮（或点击/悬停）后按 `Enter` / `Space` / `ArrowDown` 打开。待删高亮态按 `Escape` 仅取消高亮并拦截传播，不会误关外层 Dialog / Drawer。
- **`readonly` 下的 `+N` 预览**：只读态禁止展开下拉、增删或清空并隐藏 `×` 按钮，但仍可点击 `+N` 胶囊打开只读弹窗查看全部已选 Token。
- **表单重置**：调用 `form.reset()` 会同时清空 `value`（`[]`）与 `inputValue`（`''`），并重置高亮索引。

## FAQ

### 为什么键入搜索词不会触发 `input` 或 `change`？

`input` 与 `change` 严格用于通知 `value: string[]` 变更；如需监听或受控管理过滤文本，请监听 `input-value-change`（React 19 写 `oninput-value-change`，Vue 写 `@input-value-change`）。

### 开启 `portal` 后动态修改宿主 CSS 变量为什么没有立刻生效？

开启 `portal` 时，浮层在创建或打开阶段会从宿主读取相关 CSS 自定义属性；动态修改宿主变量后重新打开下拉面板即可生效。
