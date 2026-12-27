# Segmented

[English](./segmented.md) | 简体中文

由 `<web-ui-segmented-trigger>` 组成的单选分段按钮组，支持点击、键盘、拖拽切换与原生 `<form>` 集成。

## 示例

### 基础受控用法

绑定 `value` 并监听 `input` 实现受控单选切换。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [day, setDay] = useState('wed')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-segmented aria-label="Weekday" value={day} onInput={event => setDay(event.currentTarget.value)}>
        <web-ui-segmented-trigger value="mon">周一</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="tue">周二</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="wed">周三</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="thu">周四</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="fri">周五</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output className="text-sm text-(--wui-color-text-secondary)">当前选中：{day}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-segmented aria-label="Weekday" :value="day" @input="day = $event.currentTarget.value">
      <web-ui-segmented-trigger value="mon">周一</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="tue">周二</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="wed">周三</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="thu">周四</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="fri">周五</web-ui-segmented-trigger>
    </web-ui-segmented>
    <output class="text-sm text-(--wui-color-text-secondary)">当前选中：{{ day }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const day = ref('wed')
</script>
```

### 变体对比

对比 `inset`（默认）与 `raised` 两种 track 与 indicator 材质变体。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [insetView, setInsetView] = useState('week')
  const [raisedView, setRaisedView] = useState('week')

  return (
    <div className="flex flex-wrap items-start gap-8">
      <div className="flex flex-col items-start gap-3">
        <span className="text-sm text-(--wui-color-text-secondary)">inset（默认）</span>
        <web-ui-segmented
          value={insetView}
          aria-label="inset 变体时间粒度"
          onInput={event => setInsetView(event.currentTarget.value)}
        >
          <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
        </web-ui-segmented>
        <output className="text-sm text-(--wui-color-text-secondary)">选中值：{insetView}</output>
      </div>

      <div className="flex flex-col items-start gap-3">
        <span className="text-sm text-(--wui-color-text-secondary)">raised</span>
        <web-ui-segmented
          variant="raised"
          aria-label="raised 变体时间粒度"
          value={raisedView}
          onInput={event => setRaisedView(event.currentTarget.value)}
        >
          <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
        </web-ui-segmented>
        <output className="text-sm text-(--wui-color-text-secondary)">选中值：{raisedView}</output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-start gap-8">
    <div class="flex flex-col items-start gap-3">
      <span class="text-sm text-(--wui-color-text-secondary)">inset（默认）</span>
      <web-ui-segmented
        :value="insetView"
        aria-label="inset 变体时间粒度"
        @input="insetView = $event.currentTarget.value"
      >
        <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output class="text-sm text-(--wui-color-text-secondary)">选中值：{{ insetView }}</output>
    </div>

    <div class="flex flex-col items-start gap-3">
      <span class="text-sm text-(--wui-color-text-secondary)">raised</span>
      <web-ui-segmented
        variant="raised"
        aria-label="raised 变体时间粒度"
        :value="raisedView"
        @input="raisedView = $event.currentTarget.value"
      >
        <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output class="text-sm text-(--wui-color-text-secondary)">选中值：{{ raisedView }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const insetView = ref('week')
const raisedView = ref('week')
</script>
```

### 选项和 group 的禁用状态

在单个 trigger 上设置 `disabled` 禁用单项，或在 `<web-ui-segmented>` 上设置 `disabled` 禁用整组。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('list')
  const [lockedView] = useState('list')

  return (
    <div className="flex flex-wrap items-start gap-8">
      <div className="flex flex-col items-start gap-3">
        <span className="text-sm text-(--wui-color-text-secondary)">单项 disabled</span>
        <web-ui-segmented value={view} aria-label="单项禁用视图" onInput={event => setView(event.currentTarget.value)}>
          <web-ui-segmented-trigger value="list">列表</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="grid" disabled>
            网格
          </web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="board">看板</web-ui-segmented-trigger>
        </web-ui-segmented>
        <output className="text-sm text-(--wui-color-text-secondary)">选中值：{view}</output>
      </div>

      <div className="flex flex-col items-start gap-3">
        <span className="text-sm text-(--wui-color-text-secondary)">组级 disabled</span>
        <web-ui-segmented disabled aria-label="整组禁用视图" value={lockedView}>
          <web-ui-segmented-trigger value="list">列表</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="grid">网格</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="board">看板</web-ui-segmented-trigger>
        </web-ui-segmented>
        <output className="text-sm text-(--wui-color-text-secondary)">选中值：{lockedView}（不可切换）</output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-start gap-8">
    <div class="flex flex-col items-start gap-3">
      <span class="text-sm text-(--wui-color-text-secondary)">单项 disabled</span>
      <web-ui-segmented :value="view" aria-label="单项禁用视图" @input="view = $event.currentTarget.value">
        <web-ui-segmented-trigger value="list">列表</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="grid" disabled>网格</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="board">看板</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output class="text-sm text-(--wui-color-text-secondary)">选中值：{{ view }}</output>
    </div>

    <div class="flex flex-col items-start gap-3">
      <span class="text-sm text-(--wui-color-text-secondary)">组级 disabled</span>
      <web-ui-segmented disabled aria-label="整组禁用视图" :value="lockedView">
        <web-ui-segmented-trigger value="list">列表</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="grid">网格</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="board">看板</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output class="text-sm text-(--wui-color-text-secondary)">选中值：{{ lockedView }}（不可切换）</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const view = ref('list')
const lockedView = ref('list')
</script>
```

### 仅图标

纯图标 trigger 需各自提供 `aria-label` 以保证无障碍可访问性。

```tsx
import { lucideLayoutGrid, lucideList, lucideSettings } from '@greypan/icons'
import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('grid')

  return (
    <web-ui-segmented aria-label="View mode" value={view} onInput={event => setView(event.currentTarget.value)}>
      <web-ui-segmented-trigger value="grid" aria-label="Grid view">
        <web-ui-icon icon={lucideLayoutGrid}></web-ui-icon>
      </web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="list" aria-label="List view">
        <web-ui-icon icon={lucideList}></web-ui-icon>
      </web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="settings" aria-label="Settings view">
        <web-ui-icon icon={lucideSettings}></web-ui-icon>
      </web-ui-segmented-trigger>
    </web-ui-segmented>
  )
}
```

```vue
<template>
  <web-ui-segmented aria-label="View mode" :value="view" @input="view = $event.currentTarget.value">
    <web-ui-segmented-trigger value="grid" aria-label="Grid view">
      <web-ui-icon :icon="lucideLayoutGrid"></web-ui-icon>
    </web-ui-segmented-trigger>
    <web-ui-segmented-trigger value="list" aria-label="List view">
      <web-ui-icon :icon="lucideList"></web-ui-icon>
    </web-ui-segmented-trigger>
    <web-ui-segmented-trigger value="settings" aria-label="Settings view">
      <web-ui-icon :icon="lucideSettings"></web-ui-icon>
    </web-ui-segmented-trigger>
  </web-ui-segmented>
</template>

<script setup lang="ts">
import { lucideLayoutGrid, lucideList, lucideSettings } from '@greypan/icons'
import { ref } from 'vue'

const view = ref('grid')
</script>
```

### 表单字段

通过 `name` 将当前选中值随 `FormData` 提交，并支持 `form.reset()` 恢复初始值。

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')
  const [day, setDay] = useState('wed')

  return (
    <form
      ref={formRef}
      className="flex flex-col items-start gap-3"
      onSubmit={event => {
        event.preventDefault()
        const fields: string[] = []
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === 'string') fields.push(`${name}=${value}`)
        }
        setSubmitted(fields.join(' · '))
      }}
    >
      <web-ui-segmented name="day" aria-label="工作日" value={day} onInput={event => setDay(event.currentTarget.value)}>
        <web-ui-segmented-trigger value="mon">周一</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="tue">周二</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="wed">周三</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="thu">周四</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="fri">周五</web-ui-segmented-trigger>
      </web-ui-segmented>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button type="submit">提交</web-ui-button>
        <web-ui-button
          onClick={() => {
            formRef.current?.reset()
            setSubmitted('')
            setDay('wed')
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
  <form ref="form" class="flex flex-col items-start gap-3" @submit="onSubmit">
    <web-ui-segmented name="day" aria-label="工作日" :value="day" @input="day = $event.currentTarget.value">
      <web-ui-segmented-trigger value="mon">周一</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="tue">周二</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="wed">周三</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="thu">周四</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="fri">周五</web-ui-segmented-trigger>
    </web-ui-segmented>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button type="submit">提交</web-ui-button>
      <web-ui-button @click="reset">重置</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">
        {{ submitted === '' ? '尚未提交' : submitted }}
      </output>
    </div>
  </form>
</template>

<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'

const submitted = ref('')
const day = ref('wed')
const form = useTemplateRef('form')

function onSubmit(event: Event) {
  event.preventDefault()
  const fields: string[] = []
  for (const [name, value] of new FormData(event.currentTarget as HTMLFormElement)) {
    if (typeof value === 'string') fields.push(`${name}=${value}`)
  }
  submitted.value = fields.join(' · ')
}

function reset() {
  form.value?.reset()
  submitted.value = ''
  day.value = 'wed'
}
</script>
```

### input 和 change 事件

用户切换会依次派发 `input` 与 `change`，程序化更新 `value` 不派发事件。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('week')
  const [inputCount, setInputCount] = useState(0)
  const [changeCount, setChangeCount] = useState(0)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-segmented
        value={view}
        aria-label="事件计数时间粒度"
        onInput={event => {
          setView(event.currentTarget.value)
          setInputCount(count => count + 1)
        }}
        onChange={event => {
          setView(event.currentTarget.value)
          setChangeCount(count => count + 1)
        }}
      >
        <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output className="text-sm text-(--wui-color-text-secondary)">
        input: {inputCount} / change: {changeCount} · 当前值：{view}
      </output>
      <web-ui-button onClick={() => setView('month')}>外部设为「月」</web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-segmented :value="view" aria-label="事件计数时间粒度" @input="onInput" @change="onChange">
      <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
    </web-ui-segmented>
    <output class="text-sm text-(--wui-color-text-secondary)">
      input: {{ inputCount }} / change: {{ changeCount }} · 当前值：{{ view }}
    </output>
    <web-ui-button @click="view = 'month'">外部设为「月」</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEvent, WebUiSegmented } from '@greypan/web-ui'
import { ref } from 'vue'

const view = ref('week')
const inputCount = ref(0)
const changeCount = ref(0)

function onInput(event: WebUiEvent<WebUiSegmented, 'input'>) {
  view.value = event.currentTarget.value
  inputCount.value += 1
}

function onChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  view.value = event.currentTarget.value
  changeCount.value += 1
}
</script>
```

## API

### 属性

| 名称         | 说明                                                                                                 | 类型                  | 默认值    |
| ------------ | ---------------------------------------------------------------------------------------------------- | --------------------- | --------- |
| `name`       | 表单字段名。                                                                                         | `string`              | `''`      |
| `variant`    | 材质变体：`inset`（默认）或 `raised`。                                                               | `'inset' \| 'raised'` | `'inset'` |
| `disabled`   | 禁用全部触发器。                                                                                     | `boolean`             | `false`   |
| `full`       | 撑满父容器宽度并将所有触发器均分等宽。                                                               | `boolean`             | `false`   |
| `required`   | 只反射属性，不参与校验。                                                                             | `boolean`             | `false`   |
| `aria-label` | 组的可访问名称；`aria-labelledby` 无法跨组件边界解析，名称转发到 shadow 内的 `role="listbox"` 元素。 | `string`              | -         |
| `value`      | 当前选中值。                                                                                         | `string`              | `''`      |

### 事件

| 名称     | 说明                                           |
| -------- | ---------------------------------------------- |
| `input`  | 用户点击、使用键盘或结束拖拽改变选中项时触发。 |
| `change` | 与 `input` 成对派发，一次切换各一次。          |

### Slot

| 名称      | 说明                                     |
| --------- | ---------------------------------------- |
| `default` | 投影 `<web-ui-segmented-trigger>` 子项。 |

### CSS 变量

| 名称                           | 说明                                                                                                | 默认值   |
| ------------------------------ | --------------------------------------------------------------------------------------------------- | -------- |
| `--wui-segmented-trigger-flex` | `full` 模式下子项 `<web-ui-segmented-trigger>` 的 `flex` 属性值；设为 `1 1 auto` 可按文案宽度分配。 | `1 1 0%` |

## FAQ

### 键盘导航和拖拽切换有什么规则？

Tab 进入当前选中项（无选中项时进入首个启用项），组内只有这一项参与 Tab 顺序。`ArrowLeft` / `ArrowRight` 在启用项间循环移动焦点并更新选中值，`Home` / `End` 移至首个 / 末个启用项（跳过禁用项），`ArrowUp` / `ArrowDown` 不移动焦点。按住当前项横向拖拽可滑动 indicator（触发器宽度不等时自动匹配离中心最近一项的宽度），松手或快速划过时吸附切换，并通过 `touch-action: none` 防止触屏滚动中断手势。

### 为什么要用 aria-label 而不是 aria-labelledby？

`aria-label` 会转发到 shadow DOM 内的 `role="listbox"` 元素。`aria-labelledby` 的 IDREF 无法跨组件边界解析，因此请直接用 `aria-label` 为组命名。

### inset、raised 变体与按压态、文字色有何区别？

`inset`（默认，非法值也回退至此）将 indicator 嵌在带描边环与投影的 track 内，`raised` 让 indicator 浮在无描边 track 上方。两者共用相同的透明玻璃按压 / 拖拽态，且所有标签统一使用 `--wui-color-text`（由 indicator 表达选中态，而非强调色文字）。

### 组级 disabled 和程序化修改 value 有什么行为特点？

在 `<web-ui-segmented>` 上设置 `disabled` 会为所有 trigger 提供可继承的有效禁用状态，不改写子项自身的 `disabled` 属性，并使其退出 Tab 序列且不再响应交互。直接设置 `value` 会同步子项 `checked` 并移动 indicator，但不会派发 `input` 或 `change`。

### 与原生表单如何集成？

设置 `name` 后，当前选中值以该字段名进入 `FormData`（无选中项时不提交），`form.reset()` 恢复挂载时的初值。`required` 仅反射属性，不参与原生校验。
