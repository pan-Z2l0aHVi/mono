# Input Number

[English](./input-number.md) | 简体中文

带左右步进按钮的数字输入框，支持 `min`、`max`、`step` 与 `precision`。

## 示例

### 基础用法

未传 `value` 时默认值为 `0`，编辑期间清空内容时显示 `placeholder`。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number aria-label="基础数字输入"></web-ui-input-number>
      <web-ui-input-number value={12} aria-label="带初始值数字输入"></web-ui-input-number>
      <web-ui-input-number placeholder="件" value={0}></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number aria-label="基础数字输入"></web-ui-input-number>
    <web-ui-input-number :value="12" aria-label="带初始值数字输入"></web-ui-input-number>
    <web-ui-input-number placeholder="件" :value="0"></web-ui-input-number>
  </div>
</template>
```

### 取值范围

通过 `min`、`max` 与 `step` 限制取值范围并设置步进幅度。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number value={5} min={0} max={10} aria-label="0 到 10"></web-ui-input-number>
      <web-ui-input-number value={20} min={0} max={100} step={5} aria-label="步进 5"></web-ui-input-number>
      <web-ui-input-number value={999} min={0} max={100} aria-label="越界钳制"></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number :value="5" :min="0" :max="10" aria-label="0 到 10"></web-ui-input-number>
    <web-ui-input-number :value="20" :min="0" :max="100" :step="5" aria-label="步进 5"></web-ui-input-number>
    <web-ui-input-number :value="999" :min="0" :max="100" aria-label="越界钳制"></web-ui-input-number>
  </div>
</template>
```

### 小数精度

通过 `precision` 控制读取与提交时保留的小数位数。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number value={1.5} precision={1} min={0} max={10} aria-label="1 位小数"></web-ui-input-number>
      <web-ui-input-number
        value={0.01}
        precision={2}
        step={0.01}
        min={0}
        max={1}
        aria-label="2 位小数步进 0.01"
      ></web-ui-input-number>
      <web-ui-input-number value={2.345} precision={2} aria-label="2 位小数"></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number :value="1.5" :precision="1" :min="0" :max="10" aria-label="1 位小数"></web-ui-input-number>
    <web-ui-input-number
      :value="0.01"
      :precision="2"
      :step="0.01"
      :min="0"
      :max="1"
      aria-label="2 位小数步进 0.01"
    ></web-ui-input-number>
    <web-ui-input-number :value="2.345" :precision="2" aria-label="2 位小数"></web-ui-input-number>
  </div>
</template>
```

### 受控值与事件

监听 `input` 实现实时受控更新，监听 `change` 获取提交点更新。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [live, setLive] = useState(1)
  const [committed, setCommitted] = useState(1)

  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-input-number
        value={live}
        min={0}
        max={99}
        step={1}
        aria-label="受控数字输入"
        onInput={event => setLive(event.currentTarget.value)}
        onChange={event => setCommitted(event.currentTarget.value)}
      ></web-ui-input-number>
      <output className="text-sm text-(--wui-color-text-secondary)">
        跟随 input：{live} · 只在提交点变化的 change：{committed}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-input-number
      :value="live"
      :min="0"
      :max="99"
      :step="1"
      aria-label="受控数字输入"
      @input="live = $event.currentTarget.value"
      @change="committed = $event.currentTarget.value"
    ></web-ui-input-number>
    <output class="text-sm text-(--wui-color-text-secondary)">
      跟随 input：{{ live }} · 只在提交点变化的 change：{{ committed }}
    </output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const live = ref(1)
const committed = ref(1)
</script>
```

### 禁用和只读

对比 `disabled`（禁用交互与校验）与 `readonly`（保留可读可复制，但禁用步进）。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number value={5} disabled aria-label="禁用数字输入"></web-ui-input-number>
      <web-ui-input-number value={5} readonly aria-label="只读数字输入"></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number :value="5" disabled aria-label="禁用数字输入"></web-ui-input-number>
    <web-ui-input-number :value="5" readonly aria-label="只读数字输入"></web-ui-input-number>
  </div>
</template>
```

### 表单值

与原生 `<form>` 提交、`required` 校验及 `form.reset()` 集成。

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')

  return (
    <form
      ref={formRef}
      className="flex flex-wrap items-center gap-4"
      onSubmit={event => {
        event.preventDefault()
        const fields: string[] = []
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === 'string') fields.push(`${name}=${value}`)
        }
        setSubmitted(fields.join(' · ') || '(没有字段)')
      }}
    >
      <web-ui-input-number
        name="quantity"
        value={3}
        min={1}
        max={9}
        step={1}
        required
        aria-label="数量"
      ></web-ui-input-number>
      <web-ui-button type="submit">提交</web-ui-button>
      <web-ui-button
        onClick={() => {
          formRef.current?.reset()
          setSubmitted('')
        }}
      >
        重置
      </web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">{submitted === '' ? '尚未提交' : submitted}</output>
    </form>
  )
}
```

```vue
<template>
  <form ref="form" class="flex flex-wrap items-center gap-4" @submit="onSubmit">
    <web-ui-input-number
      name="quantity"
      :value="3"
      :min="1"
      :max="9"
      :step="1"
      required
      aria-label="数量"
    ></web-ui-input-number>
    <web-ui-button type="submit">提交</web-ui-button>
    <web-ui-button @click="reset">重置</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">{{ submitted === '' ? '尚未提交' : submitted }}</output>
  </form>
</template>

<script setup lang="ts">
import { useTemplateRef, ref } from 'vue'

const submitted = ref('')
const form = useTemplateRef('form')

function onSubmit(event: Event) {
  event.preventDefault()
  const fields: string[] = []
  for (const [name, value] of new FormData(event.currentTarget as HTMLFormElement)) {
    if (typeof value === 'string') fields.push(`${name}=${value}`)
  }
  submitted.value = fields.join(' · ') || '(没有字段)'
}

function reset() {
  form.value?.reset()
  submitted.value = ''
}
</script>
```

### CSS 变量

通过 `--wui-input-number-width` 调整控件宽度。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-full flex-wrap items-center gap-3">
      <web-ui-input-number
        value={12}
        className="max-w-full [--wui-input-number-width:280px]"
        aria-label="加宽数字输入"
      ></web-ui-input-number>
      <web-ui-input-number
        value={12}
        className="[--wui-input-number-width:120px]"
        aria-label="窄数字输入"
      ></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-full flex-wrap items-center gap-3">
    <web-ui-input-number
      :value="12"
      class="max-w-full [--wui-input-number-width:280px]"
      aria-label="加宽数字输入"
    ></web-ui-input-number>
    <web-ui-input-number
      :value="12"
      class="[--wui-input-number-width:120px]"
      aria-label="窄数字输入"
    ></web-ui-input-number>
  </div>
</template>
```

### 自定义尺寸

通过 `--wui-control-size` 调整控件高度，步进按钮与图标会随之缩放。

```tsx
export default function Demo() {
  return (
    <web-ui-input-number style={{ '--wui-control-size': '48px' }} aria-label="自定义高度数字输入"></web-ui-input-number>
  )
}
```

```vue
<template>
  <web-ui-input-number style="--wui-control-size: 48px" aria-label="自定义高度数字输入"></web-ui-input-number>
</template>
```

### 外观变体

通过 `variant` 在 `glass`、`secondary` 与 `ghost` 外观变体之间切换。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number variant="glass" value={12} aria-label="Glass 变体"></web-ui-input-number>
      <web-ui-input-number variant="secondary" value={12} aria-label="Secondary 变体"></web-ui-input-number>
      <web-ui-input-number variant="ghost" value={12} aria-label="Ghost 变体"></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number variant="glass" :value="12" aria-label="Glass 变体"></web-ui-input-number>
    <web-ui-input-number variant="secondary" :value="12" aria-label="Secondary 变体"></web-ui-input-number>
    <web-ui-input-number variant="ghost" :value="12" aria-label="Ghost 变体"></web-ui-input-number>
  </div>
</template>
```

## API

### 属性

| 名称                  | 说明                                                                                     | 类型                                | 默认值     |
| --------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------- | ---------- |
| `placeholder`         | 占位文本；只在编辑中清空内容时露出。                                                     | `string`                            | `''`       |
| `variant`             | 外观变体：`glass`（玻璃）、`secondary`（浅灰填充 + 更深步进按钮）、`ghost`（透明无框）。 | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`  |
| `name`                | 表单字段名。                                                                             | `string`                            | `''`       |
| `disabled`            | 禁用状态。                                                                               | `boolean`                           | `false`    |
| `readonly`            | 只读状态；步进按钮与键盘增减都不生效。                                                   | `boolean`                           | `false`    |
| `required`            | 必填校验。                                                                               | `boolean`                           | `false`    |
| `value`               | 当前值，也是表单提交值；越界写入会收敛到范围端点。                                       | `number`                            | `0`        |
| `min`                 | 最小值。                                                                                 | `number`                            | `0`        |
| `max`                 | 最大值。                                                                                 | `number`                            | `Infinity` |
| `step`                | 步进幅度；未显式设置 `precision` 时，其小数位数决定默认规整精度。                        | `number`                            | `1`        |
| `precision`           | 显式设置时按该值规整；设为 `null` 或移除属性时按 `step` 推导。                           | `number \| null`                    | `0`        |
| `aria-label`          | 输入框的无障碍名称。                                                                     | `string`                            | —          |
| `aria-labelledby`     | 无障碍名称引用，用于命名原生输入框。                                                     | `string`                            | —          |
| `aria-decrease-label` | 减少按钮的无障碍名称；未设置时回退内置英文文案（`Decrease`）。                           | `string`                            | `''`       |
| `aria-increase-label` | 增加按钮的无障碍名称；未设置时回退内置英文文案（`Increase`）。                           | `string`                            | `''`       |

### 事件

| 名称     | 说明                                                                      |
| -------- | ------------------------------------------------------------------------- |
| `input`  | 每敲一个字、每点一次步进按钮派发；组件没有可清空值的清除按钮。            |
| `change` | 提交点派发：文本失焦提交、ArrowUp / ArrowDown。点击步进按钮不派发这一条。 |

### CSS 自定义属性

| 名称                       | 说明                           | 默认值                    |
| -------------------------- | ------------------------------ | ------------------------- |
| `--wui-input-number-width` | 输入区宽度；没有 `full` 变体。 | `160px`                   |
| `--wui-color-caret`        | 文本输入光标颜色。             | `var(--wui-color-accent)` |

## FAQ

### 为什么 input-number 没有空值状态？

`value` 恒为数字（默认 `0`），越界写入会收敛到 `min` / `max`。编辑期间可以暂时输入空串、`1.` 或非数字文本而不改变 `value`（清空时露出 `placeholder`）；失焦时合法草稿写回并提交，非法或空草稿回填上一个提交值且不派发 `change`。

### precision 与 step 如何配合？

`precision` 只在读取与步进提交时生效，不参与赋值，因此 `value` 与 `precision` 的书写顺序无关。未显式设置或设为 `null` 时，规整精度按 `step` 的小数位数推导。显式设置 `precision` 不会改变 `step` 本身（例如 `precision=2` 时步幅仍是 `1`）。

### input 和 change 分别在什么时候触发？

`input` 在每次按键与每次点击步进按钮时派发；`change` 只在提交点（文本失焦提交与 ArrowUp / ArrowDown）派发，点击步进按钮不派发，因此受控写法应监听 `input` 以免漏掉步进点击。

### 原生表单校验支持哪些规则？

校验覆盖 `required`、`disabled` 与 `readonly`（编辑中清空时触发 `valueMissing` 拦下提交）。`min`、`max` 与 `step` 不参与原生约束校验，因为越界值会在提交时收敛，且小数 `step` 始终可用。`form.reset()` 会恢复挂载时的初值。

### 是否支持插槽或 focus、blur、select 方法？

不支持。与 `<web-ui-input>` 不同，`web-ui-input-number` 没有插槽（子节点不会渲染），也不将 `focus()`、`blur()`、`select()` 委托给内部输入框。焦点态反映为宿主上的 `focused` 属性。

### 如何自定义宽度和步进按钮尺寸？

通过 `--wui-input-number-width`（默认 `160px`，没有 `full` 属性）控制宽度，最小宽度与高度受 `--wui-control-size`（`36px`）约束。步进按钮默认是控件高度的 5/6，可通过 `--wui-input-number-button-size` 单独覆盖。
