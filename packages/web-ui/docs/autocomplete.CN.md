# Autocomplete

[English](./autocomplete.md) | 简体中文

可输入并按标签过滤 `web-ui-option` 候选的单值选择器，选中后回填标签并将该项的值暴露为只读的 `selected-value`。

## 示例

### 基础用法

通过 `value` 绑定输入文本，按标签过滤候选并在 `change` 中读取 `selected-value`。

```tsx
import { useState } from 'react'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']

export default function Demo() {
  const [text, setText] = useState('')
  const [picked, setPicked] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-autocomplete
        aria-label="前端框架"
        value={text}
        placeholder="输入框架名"
        onInput={event => setText(event.currentTarget.value)}
        onChange={event => {
          setText(event.currentTarget.value)
          setPicked(event.currentTarget.selectedValue)
        }}
      >
        {frameworks.map(name => (
          <web-ui-option key={name} value={name} label={name}></web-ui-option>
        ))}
      </web-ui-autocomplete>
      <output className="text-sm text-(--wui-color-text-secondary)">
        输入：{text || '(空)'} · selected-value：{picked || '(空)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-autocomplete
      aria-label="前端框架"
      :value="text"
      placeholder="输入框架名"
      @input="onInput"
      @change="onChange"
    >
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
    <output class="text-sm text-(--wui-color-text-secondary)">
      输入：{{ text || '(空)' }} · selected-value：{{ picked || '(空)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']
const text = ref('')
const picked = ref('')

function onInput(event: WebUiEvent<WebUiAutocomplete, 'input'>) {
  text.value = event.currentTarget.value
}

function onChange(event: WebUiEvent<WebUiAutocomplete, 'change'>) {
  text.value = event.currentTarget.value
  picked.value = event.currentTarget.selectedValue
}
</script>
```

### 筛选模式

在 `contains`（默认）、`prefix` 与 `none` 之间切换 `filter`，控制候选的匹配方式。

```tsx
import { useState } from 'react'

type FilterMode = 'contains' | 'prefix' | 'none'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']

export default function Demo() {
  const [mode, setMode] = useState<FilterMode>('contains')

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-select
          className="[--wui-input-width:140px]"
          aria-label="过滤模式"
          value={mode}
          onChange={event => setMode(event.currentTarget.value as FilterMode)}
        >
          <web-ui-option value="contains" label="contains"></web-ui-option>
          <web-ui-option value="prefix" label="prefix"></web-ui-option>
          <web-ui-option value="none" label="none"></web-ui-option>
        </web-ui-select>
        <output className="text-sm text-(--wui-color-text-secondary)">当前模式：{mode}</output>
      </div>
      <web-ui-autocomplete aria-label="过滤模式演示" filter={mode} placeholder="输入框架名">
        {frameworks.map(name => (
          <web-ui-option key={name} value={name} label={name}></web-ui-option>
        ))}
      </web-ui-autocomplete>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-select class="[--wui-input-width:140px]" aria-label="过滤模式" :value="mode" @change="onModeChange">
        <web-ui-option value="contains" label="contains"></web-ui-option>
        <web-ui-option value="prefix" label="prefix"></web-ui-option>
        <web-ui-option value="none" label="none"></web-ui-option>
      </web-ui-select>
      <output class="text-sm text-(--wui-color-text-secondary)">当前模式：{{ mode }}</output>
    </div>
    <web-ui-autocomplete aria-label="过滤模式演示" :filter="mode" placeholder="输入框架名">
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEvent, WebUiSelect } from '@greypan/web-ui'
import { ref } from 'vue'

type FilterMode = 'contains' | 'prefix' | 'none'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']
const mode = ref<FilterMode>('contains')

function onModeChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  mode.value = event.currentTarget.value as FilterMode
}
</script>
```

### change 事件和 selected-value

对比 `input` 实时输入与 `change` 提交时的 `selected-value`。

```tsx
import { useState } from 'react'

const cities = [
  { label: '北京', value: 'beijing' },
  { label: '上海', value: 'shanghai' },
  { label: '广州', value: 'guangzhou' },
  { label: '深圳', value: 'shenzhen' }
]

export default function Demo() {
  const [text, setText] = useState('')
  const [liveSelected, setLiveSelected] = useState('')
  const [committed, setCommitted] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-autocomplete
        aria-label="城市选择"
        placeholder="选中北京后再删掉一个字"
        onInput={event => {
          const host = event.currentTarget
          setText(host.value)
          // selected-value 在组件的更新周期里派生，下一帧读到的才是与当前文本对应的值
          requestAnimationFrame(() => setLiveSelected(host.selectedValue))
        }}
        onChange={event => {
          setText(event.currentTarget.value)
          setLiveSelected(event.currentTarget.selectedValue)
          setCommitted(event.currentTarget.selectedValue)
        }}
      >
        {cities.map(city => (
          <web-ui-option key={city.value} value={city.value} label={city.label}></web-ui-option>
        ))}
      </web-ui-autocomplete>
      <output className="text-sm text-(--wui-color-text-secondary)">
        输入：{text || '(空)'} · selected-value：{liveSelected || '(空)'}
      </output>
      <output className="text-sm text-(--wui-color-text-secondary)">
        最近一次 change 的 selected-value：{committed || '(空)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-autocomplete aria-label="城市选择" placeholder="选中北京后再删掉一个字" @input="onInput" @change="onChange">
      <web-ui-option v-for="city in cities" :key="city.value" :value="city.value" :label="city.label"></web-ui-option>
    </web-ui-autocomplete>
    <output class="text-sm text-(--wui-color-text-secondary)">
      输入：{{ text || '(空)' }} · selected-value：{{ liveSelected || '(空)' }}
    </output>
    <output class="text-sm text-(--wui-color-text-secondary)">
      最近一次 change 的 selected-value：{{ committed || '(空)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const cities = [
  { label: '北京', value: 'beijing' },
  { label: '上海', value: 'shanghai' },
  { label: '广州', value: 'guangzhou' },
  { label: '深圳', value: 'shenzhen' }
]
const text = ref('')
const liveSelected = ref('')
const committed = ref('')

function onInput(event: WebUiEvent<WebUiAutocomplete, 'input'>) {
  const host = event.currentTarget
  text.value = host.value
  // selected-value 在组件的更新周期里派生，下一帧读到的才是与当前文本对应的值
  requestAnimationFrame(() => (liveSelected.value = host.selectedValue))
}

function onChange(event: WebUiEvent<WebUiAutocomplete, 'change'>) {
  text.value = event.currentTarget.value
  liveSelected.value = event.currentTarget.selectedValue
  committed.value = event.currentTarget.selectedValue
}
</script>
```

### 触发方式

使用 `trigger="none"` 关闭自动展开，通过 `show()` 和 `hide()` 以代码方式控制面板开合。

```tsx
import type { WebUiAutocomplete } from '@greypan/web-ui'
import { useRef, useState } from 'react'

export default function Demo() {
  const field = useRef<WebUiAutocomplete>(null)
  const [last, setLast] = useState('—')

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <web-ui-autocomplete
        ref={field}
        trigger="none"
        placeholder="none 模式"
        aria-label="none 模式"
        onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}
      >
        <web-ui-option value="bug" label="缺陷"></web-ui-option>
        <web-ui-option value="feature" label="需求"></web-ui-option>
      </web-ui-autocomplete>
      <div className="flex flex-wrap items-center gap-2">
        <web-ui-button size="28" variant="secondary" onClick={() => field.current?.show()}>
          show()
        </web-ui-button>
        <web-ui-button size="28" variant="secondary" onClick={() => field.current?.hide()}>
          hide()
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">最近一次 detail.open = {last}</output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <web-ui-autocomplete
      ref="field"
      trigger="none"
      placeholder="none 模式"
      aria-label="none 模式"
      @open-change="last = $event.detail.open ? 'true' : 'false'"
    >
      <web-ui-option value="bug" label="缺陷"></web-ui-option>
      <web-ui-option value="feature" label="需求"></web-ui-option>
    </web-ui-autocomplete>
    <div class="flex flex-wrap items-center gap-2">
      <web-ui-button size="28" variant="secondary" @click="field?.show()">show()</web-ui-button>
      <web-ui-button size="28" variant="secondary" @click="field?.hide()">hide()</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">最近一次 detail.open = {{ last }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete } from '@greypan/web-ui'
import { ref, useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiAutocomplete>('field')
const last = ref('—')
</script>
```

### 自定义 trigger slot

通过 `trigger` slot 用多行 `web-ui-textarea` 替换默认输入框。

```tsx
import type { WebUiAutocomplete } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiAutocomplete>(null)

  return (
    <div className="flex w-full max-w-full flex-col items-start gap-3">
      <web-ui-autocomplete
        ref={fieldRef}
        className="max-w-full"
        aria-label="多行自动完成"
        filter="none"
        trigger="click focus"
      >
        <web-ui-textarea
          slot="trigger"
          rows={3}
          className="max-w-full [--wui-textarea-width:320px]"
          aria-label="多行自动完成输入"
          placeholder="多行触发器：Enter 换行，Escape 或失焦关闭面板"
        ></web-ui-textarea>
        <web-ui-option value="bug" label="缺陷"></web-ui-option>
        <web-ui-option value="feature" label="需求"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-button onClick={() => fieldRef.current?.focus()}>聚焦 trigger</web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-full flex-col items-start gap-3">
    <web-ui-autocomplete ref="field" class="max-w-full" aria-label="多行自动完成" filter="none" trigger="click focus">
      <web-ui-textarea
        slot="trigger"
        :rows="3"
        class="max-w-full [--wui-textarea-width:320px]"
        aria-label="多行自动完成输入"
        placeholder="多行触发器：Enter 换行，Escape 或失焦关闭面板"
      ></web-ui-textarea>
      <web-ui-option value="bug" label="缺陷"></web-ui-option>
      <web-ui-option value="feature" label="需求"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-button @click="field?.focus()">聚焦 trigger</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiAutocomplete>('field')
</script>
```

### 允许自定义值

开启 `allow-custom-value` 后，按 Enter 可提交不在候选列表中的输入文本。

```tsx
import { useState } from 'react'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']

export default function Demo() {
  const [submitted, setSubmitted] = useState('')
  const [selected, setSelected] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-autocomplete
        aria-label="自定义输入值"
        allowCustomValue
        placeholder="输入候选之外的文本后按 Enter"
        onChange={event => {
          setSubmitted(event.currentTarget.value)
          setSelected(event.currentTarget.selectedValue)
        }}
      >
        {frameworks.map(name => (
          <web-ui-option key={name} value={name} label={name}></web-ui-option>
        ))}
      </web-ui-autocomplete>
      <output className="text-sm text-(--wui-color-text-secondary)">
        最近提交：{submitted || '(空)'} · selected-value：{selected || '(空)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-autocomplete
      aria-label="自定义输入值"
      allow-custom-value
      placeholder="输入候选之外的文本后按 Enter"
      @change="onChange"
    >
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
    <output class="text-sm text-(--wui-color-text-secondary)">
      最近提交：{{ submitted || '(空)' }} · selected-value：{{ selected || '(空)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']
const submitted = ref('')
const selected = ref('')

function onChange(event: WebUiEvent<WebUiAutocomplete, 'change'>) {
  submitted.value = event.currentTarget.value
  selected.value = event.currentTarget.selectedValue
}
</script>
```

### 禁用和只读

`disabled` 与 `readonly` 均照常显示当前 `value`，同时阻止输入与展开面板。

```tsx
const frameworks = ['Vue', 'React', 'Svelte', 'Angular']

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-autocomplete aria-label="禁用状态示例" value="Vue" disabled placeholder="禁用">
        {frameworks.map(name => (
          <web-ui-option key={name} value={name} label={name}></web-ui-option>
        ))}
      </web-ui-autocomplete>
      <web-ui-autocomplete aria-label="只读状态示例" value="Vue" readonly placeholder="只读">
        {frameworks.map(name => (
          <web-ui-option key={name} value={name} label={name}></web-ui-option>
        ))}
      </web-ui-autocomplete>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-autocomplete aria-label="禁用状态示例" value="Vue" disabled placeholder="禁用">
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-autocomplete aria-label="只读状态示例" value="Vue" readonly placeholder="只读">
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
  </div>
</template>

<script setup lang="ts">
const frameworks = ['Vue', 'React', 'Svelte', 'Angular']
</script>
```

### 输入框配置

为默认 trigger 配置 `clearable`、`autocomplete` 以及 `prefix` / `suffix` slot。

```tsx
export default function Demo() {
  return (
    <web-ui-autocomplete aria-label="搜索框架" clearable autocomplete="off" placeholder="搜索">
      <span slot="prefix">🔍</span>
      <span slot="suffix">⌘K</span>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-autocomplete>
  )
}
```

```vue
<template>
  <web-ui-autocomplete aria-label="搜索框架" clearable autocomplete="off" placeholder="搜索">
    <span slot="prefix">🔍</span>
    <span slot="suffix">⌘K</span>
    <web-ui-option value="react" label="React"></web-ui-option>
    <web-ui-option value="vue" label="Vue"></web-ui-option>
  </web-ui-autocomplete>
</template>
```

### 外观变体

通过 `variant` 在 `glass`（默认）、`secondary` 与 `ghost` 三种默认输入框外观间切换。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-autocomplete aria-label="Glass 变体" variant="glass" placeholder="Glass（默认）">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete aria-label="Secondary 变体" variant="secondary" placeholder="Secondary 浅灰">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete aria-label="Ghost 变体" variant="ghost" placeholder="Ghost 无框">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-autocomplete aria-label="Glass 变体" variant="glass" placeholder="Glass（默认）">
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-autocomplete aria-label="Secondary 变体" variant="secondary" placeholder="Secondary 浅灰">
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-autocomplete aria-label="Ghost 变体" variant="ghost" placeholder="Ghost 无框">
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-autocomplete>
  </div>
</template>
```

### 长列表滚动

候选列表超出默认 `280px` 最大高度时，在面板内部启用纵向滚动。

```tsx
const languages = [
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'rust', label: 'Rust' },
  { value: 'go', label: 'Go' },
  { value: 'java', label: 'Java' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'swift', label: 'Swift' },
  { value: 'csharp', label: 'C#' },
  { value: 'cpp', label: 'C++' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'elixir', label: 'Elixir' },
  { value: 'zig', label: 'Zig' },
  { value: 'ocaml', label: 'OCaml' }
]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-autocomplete aria-label="少量候选" placeholder="少量候选（无滚动条）">
        <web-ui-option value="typescript" label="TypeScript"></web-ui-option>
        <web-ui-option value="rust" label="Rust"></web-ui-option>
        <web-ui-option value="go" label="Go"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete aria-label="编程语言长列表" placeholder="搜索语言（超出 280px 滚动）">
        {languages.map(lang => (
          <web-ui-option key={lang.value} value={lang.value} label={lang.label}></web-ui-option>
        ))}
      </web-ui-autocomplete>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-autocomplete aria-label="少量候选" placeholder="少量候选（无滚动条）">
      <web-ui-option value="typescript" label="TypeScript"></web-ui-option>
      <web-ui-option value="rust" label="Rust"></web-ui-option>
      <web-ui-option value="go" label="Go"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-autocomplete aria-label="编程语言长列表" placeholder="搜索语言（超出 280px 滚动）">
      <web-ui-option
        v-for="lang in languages"
        :key="lang.value"
        :value="lang.value"
        :label="lang.label"
      ></web-ui-option>
    </web-ui-autocomplete>
  </div>
</template>

<script setup lang="ts">
const languages = [
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'rust', label: 'Rust' },
  { value: 'go', label: 'Go' },
  { value: 'java', label: 'Java' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'swift', label: 'Swift' },
  { value: 'csharp', label: 'C#' },
  { value: 'cpp', label: 'C++' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'elixir', label: 'Elixir' },
  { value: 'zig', label: 'Zig' },
  { value: 'ocaml', label: 'OCaml' }
]
</script>
```

## API

### 属性

| 名称                 | 说明                                                                                                                                 | 类型                                | 默认值       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- | ------------ |
| `placeholder`        | 输入框占位文本。                                                                                                                     | `string`                            | `''`         |
| `type`               | 默认输入框类型。                                                                                                                     | `string`                            | `'text'`     |
| `autocomplete`       | 默认输入框的浏览器自动填充提示。                                                                                                     | `string`                            | `''`         |
| `clearable`          | 显示清除按钮。                                                                                                                       | `boolean`                           | `false`      |
| `full`               | 默认输入框撑满可用宽度。                                                                                                             | `boolean`                           | `false`      |
| `aria-clear-label`   | 清除按钮的无障碍名称。                                                                                                               | `string`                            | `''`         |
| `variant`            | 默认输入框的外观变体：`glass`（玻璃）、`secondary`（浅灰填充）、`ghost`（透明无框）；使用自定义 `trigger` 插槽时不干预自定义触发器。 | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`    |
| `disabled`           | 禁用态，不可输入、不可展开下拉。                                                                                                     | `boolean`                           | `false`      |
| `readonly`           | 只读态：不可输入、不可展开下拉。                                                                                                     | `boolean`                           | `false`      |
| `required`           | 必填校验。                                                                                                                           | `boolean`                           | `false`      |
| `portal`             | 在主题的 overlay 容器中渲染下拉面板。                                                                                                | `boolean`                           | `false`      |
| `placement`          | 下拉面板位置，默认在触发器正下方水平居中展开。                                                                                       | `Placement`                         | `'bottom'`   |
| `no-scroll-lock`     | 打开时不锁定页面滚动。                                                                                                               | `boolean`                           | `false`      |
| `allow-custom-value` | 允许 Enter 提交不在候选中的输入原文。                                                                                                | `boolean`                           | `false`      |
| `overlayContainer`   | 显式指定面板挂载的 overlay 容器（property，不是 attribute）。                                                                        | `OverlayContainer`                  | —            |
| `name`               | 表单字段名。                                                                                                                         | `string`                            | `''`         |
| `aria-label`         | 无障碍名称。                                                                                                                         | `string \| null`                    | `null`       |
| `aria-labelledby`    | 无障碍名称引用。                                                                                                                     | `string \| undefined`               | —            |
| `filter`             | 候选过滤模式：`contains`（默认）、`prefix` 或 `none`。                                                                               | `FilterMode`                        | `'contains'` |
| `value`              | 当前输入文本，也是表单提交值。                                                                                                       | `string`                            | `''`         |
| `trigger`            | 触发手势集合，空格或逗号分隔：`click`、`hover`、`focus`、`none`；读回为逗号分隔的规范串。                                            | `string`                            | `'click'`    |
| `show-delay`         | 悬停打开的延迟（毫秒）；只影响 hover 来源。                                                                                          | `number`                            | `200`        |
| `hide-delay`         | 悬停收起的延迟（毫秒）；只影响 hover 来源。                                                                                          | `number`                            | `100`        |
| `open`               | 声明式开关；直接写入静默，不派发 `open-change`。                                                                                     | `boolean`                           | `false`      |
| `isOpen`             | 当前是否打开（只读）。                                                                                                               | `boolean`                           | —            |

### 事件

| 名称          | 说明                                                                                    |
| ------------- | --------------------------------------------------------------------------------------- |
| `input`       | 输入时触发，`value` 为当前文本。                                                        |
| `change`      | 选中候选、提交自定义值或清除输入时触发。                                                |
| `focus`       | 触发器获得焦点时触发。                                                                  |
| `blur`        | 触发器失去焦点时触发。                                                                  |
| `open-change` | 手势或 `show()` / `hide()` 改变开合时派发，`detail.open` 是当前状态；写 `open` 不派发。 |

### Slot

| 名称      | 说明                                                                      |
| --------- | ------------------------------------------------------------------------- |
| `trigger` | 自定义触发区域内容，替换默认输入框。                                      |
| `prefix`  | 默认输入框的前缀内容。                                                    |
| `suffix`  | 默认输入框的后缀内容。                                                    |
| `default` | 投影 `<web-ui-option>` 候选；其他节点同样算面板内容，可用来放自定义空态。 |

### 方法

| 名称       | 说明                                                                                                                                      |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `focus()`  | 聚焦当前触发器：`web-ui-input` / `web-ui-textarea` 触发器把焦点交给内部原生控件，没有自己的焦点重定向的自定义触发器则聚焦触发器元素自身。 |
| `blur()`   | 让当前触发器失焦。                                                                                                                        |
| `show()`   | 打开面板并派发 `open-change`；`none` 下同样可用。                                                                                         |
| `hide()`   | 关闭面板并派发 `open-change`；已关闭时不产生效果。                                                                                        |
| `toggle()` | 按当前 `open` 切换，并派发 `open-change`。                                                                                                |

### CSS 自定义属性

| 名称                            | 说明                 | 默认值                    |
| ------------------------------- | -------------------- | ------------------------- |
| `--wui-autocomplete-max-width`  | 下拉框最大宽度       | `500px`                   |
| `--wui-autocomplete-max-height` | 下拉滚动区域最大高度 | `280px`                   |
| `--wui-overlay-min-width`       | 下拉框最小宽度       | `200px`                   |
| `--wui-color-caret`             | 输入框文本光标颜色   | `var(--wui-color-accent)` |

## FAQ

### value 与 selected-value 在 input 和 change 时有什么区别？

`value` 是当前输入文本（也是表单提交值），`selected-value` 是匹配到的可用选项的值；当输入与任何可用选项的标签都不完全一致时，`selected-value` 会清空。由于 `selected-value` 在组件更新周期内派生，在 `input` 回调中读取需要等一帧（`requestAnimationFrame`）；在 `change` 回调中读到的则是当次提交的值。点击清除按钮（`clearable`）会依次派发 `input` 和 `change`。

### 下拉面板什么时候会自动展开或保持关闭？

自动手势（点击、键入、方向键、聚焦、悬停）只有在面板内存在可展示内容时才会展开：匹配的候选，或 `default` slot 中的其他元素（例如自定义空态；被过滤或 `hidden` 的候选、注释、纯空白文本与 `script` / `style` / `template` 节点不计入）。打开期间最后一段内容消失时，面板会立即收起。`show()` 与直接写 `open` 仍可空开面板，关闭态新增内容不会自动展开。

### trigger 模式和悬停延迟如何配合工作？

`trigger` 接受空格或逗号分隔的 `click`、`hover`、`focus`、`none`（默认 `click`）。点击输入框只打开面板而不切换关闭；关闭通过外部点击（含 `click` 时）、失焦（含 `focus` 时）、Escape（非 `none` 时）、选中候选或调用 `hide()` 完成。`none` 关闭所有自动展开（含键入与 ArrowDown），与其他手势混写时按 `none` 处理并在开发期输出 warning。`show-delay` / `hide-delay` 仅作用于 `hover` 来源的开合，其余触发方式立即生效。

### 如何使用自定义 trigger slot？多行输入有哪些行为变化？

把任意可聚焦、暴露字符串 `value` property 并派发 `input`、`click`、`focus`、`blur` 事件的可编辑元素（如 `web-ui-input` 或 `web-ui-textarea`）放进 `slot="trigger"`：

```html
<web-ui-autocomplete placeholder="描述问题">
  <web-ui-textarea slot="trigger" rows="3"></web-ui-textarea>
  <web-ui-option value="bug" label="缺陷"></web-ui-option>
  <web-ui-option value="feature" label="需求"></web-ui-option>
</web-ui-autocomplete>
```

`variant`、`prefix`、`suffix` 与默认输入框属性不作用于自定义 trigger，请直接配置自定义元素本身（下拉面板始终保持玻璃态）。使用自定义 trigger 时，shadow DOM 内的触发器包装 `<div>` 会携带 `data-custom-trigger`，overlay 始终以触发器元素为锚点；宿主自身不带该属性，外部样式无法直接选中它。组件的 `focus()` / `blur()` 委托到当前生效的触发器：`web-ui-input` 与 `web-ui-textarea` 会把焦点落到内部原生控件，没有自身焦点重定向的自定义触发器则聚焦触发器元素本身。单行自定义 trigger 保留默认 Enter 与 ArrowUp/ArrowDown 导航；多行 `<textarea>` trigger 保留 Enter 换行语义，且面板打开时 ArrowUp/ArrowDown 移动文本光标（需用指针选择候选，按 Escape 或在启用 `focus` 时失焦关闭）。

### 开启 allow-custom-value 后，Enter 提交与禁用项如何处理？

开启 `allow-custom-value` 后，无活动选项时按 Enter 会把当前输入原文（不裁剪首尾空白）作为自定义值提交，关闭面板、派发 `change` 并保持 `selected-value` 为空——即使过滤后无候选且面板未展开也同样生效。组件不会自动创建选项，输入文本命中禁用选项也不会选中它。`disabled` 与 `readonly` 在 `required` 校验上均按通过处理。

### 启用 portal 时 CSS 自定义属性何时生效？

启用 `portal` 的面板在创建时从宿主读取 `--wui-autocomplete-max-width`、`--wui-autocomplete-max-height` 和 `--wui-overlay-min-width`。更新宿主上的这些变量后，需要重新打开面板才会生效。
