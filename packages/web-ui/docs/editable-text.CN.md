# Editable Text

[English](./editable-text.md) | 简体中文

行内纯文本编辑器，点击即可就地编辑且不移动布局，Enter 或失焦提交，Escape 取消。

## 示例

### 基础用法

点击文字即可在落点位置就地编辑（或用 Tab 聚焦到末尾），编辑态自然继承周围字号与字重，不引发布局跳动。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-1.5 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-5 shadow-xs">
      <web-ui-editable-text
        value="Q4 设计系统路线图"
        aria-label="文档标题"
        className="text-lg font-semibold text-(--wui-color-text)"
      ></web-ui-editable-text>
      <web-ui-editable-text
        value="点击任意一行就地编辑，文字排版会无感延续到编辑态"
        aria-label="文档副标题"
        className="text-sm text-(--wui-color-text-secondary)"
      ></web-ui-editable-text>
    </div>
  )
}
```

```vue
<template>
  <div
    class="flex w-full max-w-md flex-col gap-1.5 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-5 shadow-xs"
  >
    <web-ui-editable-text
      value="Q4 设计系统路线图"
      aria-label="文档标题"
      class="text-lg font-semibold text-(--wui-color-text)"
    ></web-ui-editable-text>
    <web-ui-editable-text
      value="点击任意一行就地编辑，文字排版会无感延续到编辑态"
      aria-label="文档副标题"
      class="text-sm text-(--wui-color-text-secondary)"
    ></web-ui-editable-text>
  </div>
</template>
```

### 空值与占位文本

值为空时显示 `placeholder`，即使 `value` 与 `placeholder` 均为空也保留一行可点击区域。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text placeholder="未命名项目" aria-label="空值"></web-ui-editable-text>
      <web-ui-editable-text value="有值时不显示占位" placeholder="未命名项目" aria-label="有值"></web-ui-editable-text>
      <web-ui-editable-text aria-label="清空之后"></web-ui-editable-text>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text placeholder="未命名项目" aria-label="空值"></web-ui-editable-text>
    <web-ui-editable-text value="有值时不显示占位" placeholder="未命名项目" aria-label="有值"></web-ui-editable-text>
    <web-ui-editable-text aria-label="清空之后"></web-ui-editable-text>
  </div>
</template>
```

### 多行

按 `pre-wrap` 渲染值中已有的 `\n` 换行与自然折行，进入编辑态时内容不发生位移。

```tsx
export default function Demo() {
  return (
    <web-ui-editable-text
      className="w-80 max-w-full"
      value={'第一行按值里的换行成行\n第二行的长文案会在盒宽处折行，文字态与编辑态共用同一个盒'}
      placeholder="多行占位"
      aria-label="多行"
    ></web-ui-editable-text>
  )
}
```

```vue
<template>
  <web-ui-editable-text
    class="w-80 max-w-full"
    :value="multiline"
    placeholder="多行占位"
    aria-label="多行"
  ></web-ui-editable-text>
</template>

<script setup lang="ts">
const multiline = '第一行按值里的换行成行\n第二行的长文案会在盒宽处折行，文字态与编辑态共用同一个盒'
</script>
```

### 禁用和只读

`disabled` 阻止编辑并移出 Tab 序列（不置灰），`readonly` 仍允许聚焦与复制但拒绝输入。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text value="禁用：点不动，也不在 tab 序列里" disabled aria-label="禁用"></web-ui-editable-text>
      <web-ui-editable-text placeholder="禁用且空值：仍显示占位" disabled aria-label="禁用空值"></web-ui-editable-text>
      <web-ui-editable-text value="只读：能选中复制，改不动" readonly aria-label="只读"></web-ui-editable-text>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text value="禁用：点不动，也不在 tab 序列里" disabled aria-label="禁用"></web-ui-editable-text>
    <web-ui-editable-text placeholder="禁用且空值：仍显示占位" disabled aria-label="禁用空值"></web-ui-editable-text>
    <web-ui-editable-text value="只读：能选中复制，改不动" readonly aria-label="只读"></web-ui-editable-text>
  </div>
</template>
```

### 聚焦与全选

调用 `focus()` 或 `select()` 程序化进入编辑态，其中 `select()` 会同时全选内容。

```tsx
import type { WebUiEditableText } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiEditableText>(null)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text ref={fieldRef} value="全选之后可以直接输入替换" aria-label="替换"></web-ui-editable-text>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button onClick={() => fieldRef.current?.focus()}>聚焦</web-ui-button>
        <web-ui-button onClick={() => fieldRef.current?.select()}>全选</web-ui-button>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text ref="field" value="全选之后可以直接输入替换" aria-label="替换"></web-ui-editable-text>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button @click="field?.focus()">聚焦</web-ui-button>
      <web-ui-button @click="field?.select()">全选</web-ui-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEditableText } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiEditableText>('field')
</script>
```

### CSS 变量

通过 `--wui-editable-text-white-space`、`--wui-editable-text-overflow-wrap` 与 `--wui-color-accent` 自定义空白、断词与光标色。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text value="AAAABBBBCCCCDDDDEEEE" className="w-32" aria-label="长串断词"></web-ui-editable-text>
      <web-ui-editable-text
        value={'空白按原样保留\n默认就是 pre-wrap'}
        className="w-40 [--wui-editable-text-white-space:pre]"
        aria-label="保留空白"
      ></web-ui-editable-text>
      <web-ui-editable-text
        value="光标色改到这个 accent"
        className="[--wui-color-accent:#7c3aed]"
      ></web-ui-editable-text>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text value="AAAABBBBCCCCDDDDEEEE" class="w-32" aria-label="长串断词"></web-ui-editable-text>
    <web-ui-editable-text
      :value="spacing"
      class="w-40 [--wui-editable-text-white-space:pre]"
      aria-label="保留空白"
    ></web-ui-editable-text>
    <web-ui-editable-text value="光标色改到这个 accent" class="[--wui-color-accent:#7c3aed]"></web-ui-editable-text>
  </div>
</template>

<script setup lang="ts">
const spacing = '空白按原样保留\n默认就是 pre-wrap'
</script>
```

### 受控值与提交

监听 `input` 获取实时草稿，监听 `change` 在 Enter 或失焦提交时同步最终值。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [title, setTitle] = useState('季度复盘')
  const [draft, setDraft] = useState('')
  const [committed, setCommitted] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text
        value={title}
        aria-label="标题"
        placeholder="未命名"
        onInput={event => setDraft(event.currentTarget.value)}
        onChange={event => {
          setTitle(event.currentTarget.value)
          setCommitted(event.currentTarget.value)
        }}
      ></web-ui-editable-text>
      <output className="text-sm text-(--wui-color-text-secondary)">
        input 草稿：{draft || '(还没有输入)'} · change 提交：{committed || '(未提交)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text
      :value="title"
      aria-label="标题"
      placeholder="未命名"
      @input="onInput"
      @change="onChange"
    ></web-ui-editable-text>
    <output class="text-sm text-(--wui-color-text-secondary)">
      input 草稿：{{ draft || '(还没有输入)' }} · change 提交：{{ committed || '(未提交)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const title = ref('季度复盘')
const draft = ref('')
const committed = ref('')

function onInput(event: WebUiEvent<WebUiEditableText, 'input'>) {
  draft.value = event.currentTarget.value
}

function onChange(event: WebUiEvent<WebUiEditableText, 'change'>) {
  const value = event.currentTarget.value
  title.value = value
  committed.value = value
}
</script>
```

### 按 Escape 取消

按 Escape 恢复进入编辑前的值、将焦点交还宿主，并派发不冒泡的 `cancel` 事件。

```tsx
import type { WebUiEditableText } from '@greypan/web-ui'
import { useEffect, useRef, useState } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiEditableText>(null)
  const [last, setLast] = useState('还没有操作')

  useEffect(() => {
    const element = fieldRef.current
    if (!element) return
    const onCancel = () => setLast('cancel：Escape 已把值恢复成进入编辑时的状态')
    element.addEventListener('cancel', onCancel)
    return () => element.removeEventListener('cancel', onCancel)
  }, [])

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text ref={fieldRef} value="改几个字，然后按 Escape"></web-ui-editable-text>
      <output className="text-sm text-(--wui-color-text-secondary)">{last}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text value="改几个字，然后按 Escape" @cancel="onCancel"></web-ui-editable-text>
    <output class="text-sm text-(--wui-color-text-secondary)">{{ last }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const last = ref('还没有操作')

function onCancel() {
  last.value = 'cancel：Escape 已把值恢复成进入编辑时的状态'
}
</script>
```

### 表单值

通过 `name` 参与原生 `<form>` 提交，并在 `form.reset()` 时恢复挂载初值。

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
          if (typeof value === 'string') fields.push(`${name}=${value.replace(/\n/g, '\\n') || '(空)'}`)
        }
        setSubmitted(fields.join(' · ') || '(没有字段)')
      }}
    >
      <div className="flex flex-col items-start gap-1">
        <span className="text-sm text-(--wui-color-text-secondary)">标题</span>
        <web-ui-editable-text name="title" value="初始标题" aria-label="标题"></web-ui-editable-text>
      </div>
      <div className="flex flex-col items-start gap-1">
        <span className="text-sm text-(--wui-color-text-secondary)">摘要：可留空</span>
        <web-ui-editable-text
          name="bio"
          className="w-80 max-w-full"
          placeholder="写一句摘要"
          aria-label="摘要"
        ></web-ui-editable-text>
      </div>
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
    <div class="flex flex-col items-start gap-1">
      <span class="text-sm text-(--wui-color-text-secondary)">标题</span>
      <web-ui-editable-text name="title" value="初始标题" aria-label="标题"></web-ui-editable-text>
    </div>
    <div class="flex flex-col items-start gap-1">
      <span class="text-sm text-(--wui-color-text-secondary)">摘要：可留空</span>
      <web-ui-editable-text
        name="bio"
        class="w-80 max-w-full"
        placeholder="写一句摘要"
        aria-label="摘要"
      ></web-ui-editable-text>
    </div>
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
    if (typeof value === 'string') fields.push(`${name}=${value.replace(/\n/g, '\\n') || '(空)'}`)
  }
  submitted.value = fields.join(' · ') || '(没有字段)'
}

function reset() {
  form.value?.reset()
  submitted.value = ''
}
</script>
```

### 卸载时保留草稿

开启 `commit-on-unmount` 后，编辑中途被从 DOM 移除时也会按提交语义保存草稿并派发 `change`。

```tsx
import type { WebUiEditableText } from '@greypan/web-ui'
import { useEffect, useRef, useState } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiEditableText>(null)
  const [mounted, setMounted] = useState(true)
  const [saved, setSaved] = useState('')

  // 卸载由这次 render 驱动，change 到不了 React 的委托根：挂原生监听，从元素上读值
  useEffect(() => {
    const element = fieldRef.current
    if (!element) return
    const onChange = () => {
      const value = element.value
      queueMicrotask(() => setSaved(value))
    }
    element.addEventListener('change', onChange)
    return () => element.removeEventListener('change', onChange)
  }, [mounted])

  return (
    <div className="flex flex-col items-start gap-3">
      {mounted ? (
        <web-ui-editable-text
          ref={fieldRef}
          commit-on-unmount
          value="改几个字，再按下面的卸载按钮"
          aria-label="可卸载"
        ></web-ui-editable-text>
      ) : (
        <span className="text-sm text-(--wui-color-text-secondary)">这一行已经从 DOM 移除</span>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button onClick={() => setMounted(false)}>卸载这一行</web-ui-button>
        <web-ui-button onClick={() => setMounted(true)}>重新挂载</web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">卸载保住：{saved || '(还没有)'}</output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text
      v-if="mounted"
      commit-on-unmount
      value="改几个字，再按下面的卸载按钮"
      aria-label="可卸载"
      @change="saveDraft"
    ></web-ui-editable-text>
    <span v-else class="text-sm text-(--wui-color-text-secondary)">这一行已经从 DOM 移除</span>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button @click="mounted = false">卸载这一行</web-ui-button>
      <web-ui-button @click="mounted = true">重新挂载</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">卸载保住：{{ saved || '(还没有)' }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const mounted = ref(true)
const saved = ref('')

// 卸载由这次渲染驱动：change 到达时元素正在离开文档，先把值取出来再交给状态
function saveDraft(event: WebUiEvent<WebUiEditableText, 'change'>) {
  const value = event.currentTarget.value
  queueMicrotask(() => (saved.value = value))
}
</script>
```

## API

### 属性

| 名称                | 说明                                                                | 类型             | 默认值  |
| ------------------- | ------------------------------------------------------------------- | ---------------- | ------- |
| `name`              | 表单字段名。                                                        | `string`         | `''`    |
| `placeholder`       | 值为空时显示的占位文本。                                            | `string`         | `''`    |
| `disabled`          | 禁用状态，只影响行为不做视觉置灰。                                  | `boolean`        | `false` |
| `readonly`          | 只读状态：仍可聚焦全选，但不能编辑或提交。                          | `boolean`        | `false` |
| `commit-on-unmount` | 卸载时按提交语义结束编辑态；WebKit 下没有失焦，只有它才能保住草稿。 | `boolean`        | `false` |
| `aria-label`        | 无障碍名称。                                                        | `string \| null` | `null`  |
| `value`             | 当前值，也是表单提交值。                                            | `string`         | `''`    |

### 事件

| 名称     | 说明                                                    |
| -------- | ------------------------------------------------------- |
| `input`  | 每次输入时触发。                                        |
| `change` | 提交草稿时触发（Enter 或失焦），一次提交恰好一条。      |
| `cancel` | Escape 取消时触发，不冒泡不组合：监听一律挂在组件本身。 |

### 方法

| 名称       | 说明                                                                                                                                                       |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `focus()`  | 聚焦宿主并进入编辑态，光标落在文本末尾；`disabled` 时宿主没有 Tab 位，调用不产生效果。                                                                     |
| `blur()`   | 编辑态下等同失焦提交：草稿成为新值并恰好派发一次 `change`（`readonly` 时只退出编辑、不派发）。不在编辑态时是空操作；把焦点移往组件之外也是同一条提交路径。 |
| `select()` | 进入编辑态并全选内容；已在编辑态时只重新全选。`disabled` 时不进入编辑。                                                                                    |

### CSS 自定义属性

| 名称                                | 说明                                                               | 默认值                    |
| ----------------------------------- | ------------------------------------------------------------------ | ------------------------- |
| `--wui-editable-text-white-space`   | 文字态与编辑态共用的空白处理方式                                   | `pre-wrap`                |
| `--wui-editable-text-overflow-wrap` | 共用的断词处理方式；默认让长无空格串在盒内断开，与原生编辑行为一致 | `anywhere`                |
| `--wui-color-caret`                 | 编辑态文本光标颜色                                                 | `var(--wui-color-accent)` |

## FAQ

### 编辑期间 Enter、blur 和 Escape 分别如何表现？

`Enter` 与 `blur` 都会提交草稿并派发一次 `change`：`Enter` 不插入换行并把焦点交还宿主（显示键盘焦点环），`blur` 则保留用户移走后的焦点。只有 `Escape` 触发取消——恢复进入编辑前的值、交还焦点、派发 `cancel` 而不派发 `change`，并接管该按键避免同时关闭外层 drawer 或菜单。

### 为什么在 React 里监听不到 cancel 事件？

`cancel` 不冒泡也不跨 shadow 边界（`composed: false`），React 没有对应的合成事件。请直接通过 ref 在 `<web-ui-editable-text>` 元素上挂载原生 `addEventListener('cancel', ...)`。

### 什么时候需要开启 commit-on-unmount，卸载时如何读取值？

当编辑中的行可能中途被卸载（如虚拟列表或标签页切换）时，请开启 `commit-on-unmount`，因为 WebKit 移除节点时不会触发 `blur` 而会丢弃草稿。开启后，若草稿有改动会在卸载时提交并派发一次 `change`（`disabled` 与 `readonly` 下不派发）。由于框架渲染驱动的卸载会让 `change` 无法到达事件委托根，请挂载原生 `change` 监听并取出 `element.value` 写入外部状态（例如通过 `queueMicrotask`）。注意祖先设为 `display: none` 不算卸载，这类场景需主动调用 `blur()` 结束编辑。

### 支持表单必填校验或自定义排版吗？

`<web-ui-editable-text>` 会通过 `name` 提交当前值（空值以空字符串进入 `FormData`），但没有 `required` 与内置校验，必填校验需由外层处理。排版上需保证 `line-height` 不小于 `1` 以免进入编辑时文字位移；编辑态会通过宿主上的 `editing` 属性反映。在粗指针触屏设备（`@media (pointer: coarse)`）下，文字态与编辑态都会统一使用 `font-size: max(16px, 1em)`，既防止 iOS Safari 聚焦时自动放大页面，又保持两态盒尺寸完全一致。
