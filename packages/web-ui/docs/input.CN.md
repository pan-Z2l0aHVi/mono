# Input

[English](./input.md) | 简体中文

文本输入框，支持原生 `<form>` 集成、清除按钮、`prefix`/`suffix` 插槽与多种外观变体。

## 示例

### 基础用法

通过 `placeholder` 与 `value` 进行基础输入或设置初始值。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input placeholder="请输入昵称"></web-ui-input>
      <web-ui-input aria-label="已有昵称" value="web-ui"></web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input placeholder="请输入昵称"></web-ui-input>
    <web-ui-input aria-label="已有昵称" value="web-ui"></web-ui-input>
  </div>
</template>
```

### 输入类型

通过 `type` 向内部原生输入框透传标准 HTML 类型（如 `text`、`password`、`email`）。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input type="text" placeholder="文本"></web-ui-input>
      <web-ui-input type="password" placeholder="密码"></web-ui-input>
      <web-ui-input type="email" placeholder="邮箱"></web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input type="text" placeholder="文本"></web-ui-input>
    <web-ui-input type="password" placeholder="密码"></web-ui-input>
    <web-ui-input type="email" placeholder="邮箱"></web-ui-input>
  </div>
</template>
```

### 前缀和后缀

通过 `prefix` 与 `suffix` 插槽在输入区两侧放置图标或文字，空插槽自动收起不占间距。

```tsx
import { lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input aria-label="搜索" clearable placeholder="搜索组件">
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
      </web-ui-input>
      <web-ui-input aria-label="官网" value="web-ui">
        <span slot="prefix">www.</span>
        <span slot="suffix">.com</span>
      </web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input aria-label="搜索" clearable placeholder="搜索组件">
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
    </web-ui-input>
    <web-ui-input aria-label="官网" value="web-ui">
      <span slot="prefix">www.</span>
      <span slot="suffix">.com</span>
    </web-ui-input>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/web-ui/icons'
</script>
```

### 清除按钮

开启 `clearable` 在有值且可编辑时显示清除按钮，搭配 `full` 占满父容器宽度。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-input full clearable aria-label="可清除的内容" value="web-ui"></web-ui-input>
      <web-ui-input full clearable placeholder="还没有内容，所以没有清除按钮"></web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-input full clearable aria-label="可清除的内容" value="web-ui"></web-ui-input>
    <web-ui-input full clearable placeholder="还没有内容，所以没有清除按钮"></web-ui-input>
  </div>
</template>
```

### 禁用和只读

`disabled` 禁用交互并降低透明度，`readonly` 保留选中复制但拒绝输入且隐藏清除按钮。

```tsx
import { lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input disabled placeholder="禁用"></web-ui-input>
      <web-ui-input disabled aria-label="禁用且有值的输入框" value="禁用且有值"></web-ui-input>
      <web-ui-input readonly clearable aria-label="只读输入框" value="只读：可选中复制，不能改">
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
      </web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input disabled placeholder="禁用"></web-ui-input>
    <web-ui-input disabled aria-label="禁用且有值的输入框" value="禁用且有值"></web-ui-input>
    <web-ui-input readonly clearable aria-label="只读输入框" value="只读：可选中复制，不能改">
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
    </web-ui-input>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/web-ui/icons'
</script>
```

### 外观变体

通过 `variant` 切换 `glass`（默认）、`secondary`（浅灰填充）与 `ghost`（透明无边框）外观。

```tsx
import { lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input variant="glass" placeholder="Glass（默认）"></web-ui-input>
      <web-ui-input variant="secondary" placeholder="Secondary 浅灰填充"></web-ui-input>
      <web-ui-input variant="ghost" placeholder="Ghost 无边框输入"></web-ui-input>
      <web-ui-input variant="secondary" aria-label="搜索" placeholder="Secondary 带 icon">
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
      </web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input variant="glass" placeholder="Glass（默认）"></web-ui-input>
    <web-ui-input variant="secondary" placeholder="Secondary 浅灰填充"></web-ui-input>
    <web-ui-input variant="ghost" placeholder="Ghost 无边框输入"></web-ui-input>
    <web-ui-input variant="secondary" aria-label="搜索" placeholder="Secondary 带 icon">
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
    </web-ui-input>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/web-ui/icons'
</script>
```

### 受控值与事件

监听 `input` 获取每次输入、监听 `change` 获取失焦提交，并从 `event.currentTarget.value` 读取值。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [value, setValue] = useState('')
  const [committed, setCommitted] = useState('')

  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-input
        full
        clearable
        value={value}
        placeholder="输入后失焦即提交"
        onInput={event => setValue(event.currentTarget.value)}
        onChange={event => setCommitted(event.currentTarget.value)}
      ></web-ui-input>
      <output className="text-sm text-(--wui-color-text-secondary)">
        input：{value || '(空)'} / change：{committed || '(未提交)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-input
      full
      clearable
      :value="value"
      placeholder="输入后失焦即提交"
      @input="value = $event.currentTarget.value"
      @change="committed = $event.currentTarget.value"
    ></web-ui-input>
    <output class="text-sm text-(--wui-color-text-secondary)">
      input：{{ value || '(空)' }} / change：{{ committed || '(未提交)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const value = ref('')
const committed = ref('')
</script>
```

### 表单值

与原生 `<form>` 集成，支持 `required` / `email` 校验与 `form.reset()` 重置。

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')

  return (
    <form
      ref={formRef}
      className="flex w-full flex-col items-start gap-3"
      onSubmit={event => {
        event.preventDefault()
        const fields: string[] = []
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === 'string') fields.push(`${name}=${value}`)
        }
        setSubmitted(fields.join(' · ') || '(没有字段)')
      }}
    >
      <web-ui-input name="nickname" required placeholder="昵称（必填）"></web-ui-input>
      <web-ui-input name="email" type="email" placeholder="邮箱（可留空，填了要成格式）"></web-ui-input>
      <div className="flex items-center gap-3">
        <web-ui-button type="submit">提交</web-ui-button>
        <web-ui-button
          onClick={() => {
            formRef.current?.reset()
            setSubmitted('')
          }}
        >
          重置
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">
          {submitted === '' ? '尚未提交' : submitted}
        </output>
      </div>
    </form>
  )
}
```

```vue
<template>
  <form ref="form" class="flex w-full flex-col items-start gap-3" @submit="onSubmit">
    <web-ui-input name="nickname" required placeholder="昵称（必填）"></web-ui-input>
    <web-ui-input name="email" type="email" placeholder="邮箱（可留空，填了要成格式）"></web-ui-input>
    <div class="flex items-center gap-3">
      <web-ui-button type="submit">提交</web-ui-button>
      <web-ui-button @click="reset">重置</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">{{ submitted === '' ? '尚未提交' : submitted }}</output>
    </div>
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

### 聚焦与全选

调用元素实例的 `focus()`、`select()` 与 `blur()` 程序化控制内部原生输入框。

```tsx
import type { WebUiInput } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiInput>(null)

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input aria-label="待聚焦的输入框" ref={fieldRef} value="把焦点交给它"></web-ui-input>
      <web-ui-button onClick={() => fieldRef.current?.focus()}>聚焦</web-ui-button>
      <web-ui-button onClick={() => fieldRef.current?.select()}>全选</web-ui-button>
      <web-ui-button onClick={() => fieldRef.current?.blur()}>失焦</web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input aria-label="待聚焦的输入框" ref="field" value="把焦点交给它"></web-ui-input>
    <web-ui-button @click="field?.focus()">聚焦</web-ui-button>
    <web-ui-button @click="field?.select()">全选</web-ui-button>
    <web-ui-button @click="field?.blur()">失焦</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import type { WebUiInput } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiInput>('field')
</script>
```

### CSS 变量

通过 `--wui-input-width` 与 `--wui-input-clear-color` 自定义宽度与清除按钮颜色。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-full flex-wrap items-center gap-3">
      <web-ui-input
        clearable
        aria-label="较宽的输入框"
        value="宽一档、清除色改 danger"
        className="max-w-full [--wui-input-width:280px] [--wui-input-clear-color:var(--wui-color-danger)]"
      ></web-ui-input>
      <web-ui-input
        clearable
        aria-label="较窄的输入框"
        value="窄一档"
        className="[--wui-input-width:120px]"
      ></web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-full flex-wrap items-center gap-3">
    <web-ui-input
      clearable
      aria-label="较宽的输入框"
      value="宽一档、清除色改 danger"
      class="max-w-full [--wui-input-width:280px] [--wui-input-clear-color:var(--wui-color-danger)]"
    ></web-ui-input>
    <web-ui-input clearable aria-label="较窄的输入框" value="窄一档" class="[--wui-input-width:120px]"></web-ui-input>
  </div>
</template>
```

### 自定义尺寸

使用 `--wui-input-clear-size`（默认 `20px`）按比例调整清除按钮及其图标尺寸。

```tsx
export default function Demo() {
  return (
    <web-ui-input clearable value="Hello" aria-label="Text" style={{ '--wui-input-clear-size': '24px' }}></web-ui-input>
  )
}
```

```vue
<template>
  <web-ui-input clearable value="Hello" aria-label="Text" style="--wui-input-clear-size: 24px"></web-ui-input>
</template>
```

## API

### 属性

| 名称               | 说明                                                                                          | 类型                                | 默认值    |
| ------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------- | --------- |
| `type`             | HTML 输入框类型，透传给内部原生输入框。                                                       | `string`                            | `'text'`  |
| `placeholder`      | 占位文本。                                                                                    | `string`                            | `''`      |
| `autocomplete`     | 传递给原生输入框的浏览器自动填充值；空值不设置属性。                                          | `string`                            | `''`      |
| `name`             | 表单字段名。                                                                                  | `string`                            | `''`      |
| `disabled`         | 禁用状态。                                                                                    | `boolean`                           | `false`   |
| `readonly`         | 只读状态。                                                                                    | `boolean`                           | `false`   |
| `required`         | 必填校验。                                                                                    | `boolean`                           | `false`   |
| `clearable`        | 有值且未设置 `disabled` 或 `readonly` 时显示清除按钮。                                        | `boolean`                           | `false`   |
| `aria-clear-label` | 清除按钮的无障碍名称；未设置时回退内置英文文案（`Clear`）。                                   | `string`                            | `''`      |
| `full`             | 占满父容器宽度。                                                                              | `boolean`                           | `false`   |
| `variant`          | 外观变体：`glass`（玻璃）、`secondary`（浅灰填充）、`ghost`（透明无框，保留内边距与焦点环）。 | `'glass' \| 'secondary' \| 'ghost'` | `'glass'` |
| `aria-label`       | 无障碍标签。                                                                                  | `string \| null`                    | `null`    |
| `value`            | 输入值，也是表单提交值。                                                                      | `string`                            | `''`      |

### 事件

| 名称     | 说明                                                               |
| -------- | ------------------------------------------------------------------ |
| `input`  | 每次输入派发；点击清除按钮清空时一起派发。                         |
| `change` | 值改动后失焦时由内部原生控件转发一次；点击清除按钮清空时一起派发。 |
| `focus`  | 内部原生控件的 `focus`，组合但不冒泡：宿主上要监听请用捕获阶段。   |
| `blur`   | 内部原生控件的 `blur`，与 `focus` 同一条路径。                     |

### Slot

| 名称     | 说明                                               |
| -------- | -------------------------------------------------- |
| `prefix` | 输入区左侧的图标或文字；空插槽整块收起，不占间距。 |
| `suffix` | 输入区右侧的图标或文字；清除按钮画在它之前。       |

### 方法

| 名称              | 说明                                                         |
| ----------------- | ------------------------------------------------------------ |
| `focus(options?)` | 聚焦内部原生输入框；`disabled` 时不产生效果。                |
| `blur()`          | 让内部原生输入框失焦。                                       |
| `select()`        | 全选当前值；`disabled` 时不产生效果，`readonly` 下仍然可用。 |

### CSS 自定义属性

| 名称                      | 说明                                  | 默认值                           |
| ------------------------- | ------------------------------------- | -------------------------------- |
| `--wui-input-width`       | 输入区宽度；`full` 时被 `100%` 接管。 | `200px`                          |
| `--wui-input-clear-color` | 清除按钮的颜色。                      | `var(--wui-color-text-tertiary)` |
| `--wui-color-caret`       | 文本输入光标颜色。                    | `var(--wui-color-accent)`        |

## FAQ

### input、change、focus 和 blur 事件的触发与监听方式是什么？

`input` 每次输入时派发且原生冒泡组合，`change` 在值变动后失焦时以 `composed` 事件在宿主上补发。点击清除按钮会同时派发 `input` 与 `change`，确保 `v-model.lazy` 等只听 `change` 的调用方不会漏掉清空。`focus` 与 `blur` 组合但不冒泡，在宿主上监听请使用捕获阶段。

### disabled、readonly 与表单校验如何联动？

`disabled`（含外层 `<fieldset disabled>`）与 `readonly` 都会退出原生表单校验，因此在禁用或只读时空的 `required` 字段不会拦截提交。两者同时会隐藏 `clearable` 清除按钮，`form.reset()` 会回填挂载时的初值。

### 为什么隐藏了 prefix 或 suffix 节点后仍有间距？

只有未指派任何节点时，`prefix` / `suffix` 插槽才会收起。如果指派了一个 `display: none` 的节点，仍会被视为有内容并保留间距；请通过条件渲染移除该节点。

### 如何在工具栏里做可收起的搜索框且点击同级控件时不提前关闭？

使用 `bindExpandingField({ close, onEscapeClose? })`（可从 `@greypan/web-ui` 或 `@greypan/web-ui/expanding-field` 导入），并通过 `attachField()` / `attachControls()` 绑定输入框与控件容器。它会在点击同级控件时保持展开并归还焦点，焦点移出容器或进入独立弹层时自动关闭，并支持 `Escape` 退出。

### 为什么在触控设备上字号至少为 16px？

在粗指针设备上，`<web-ui-input>` 会将字号下限保持在 `16px`（即使 `--wui-font-size` 更小），以防止 iOS Safari 聚焦时自动放大页面。
