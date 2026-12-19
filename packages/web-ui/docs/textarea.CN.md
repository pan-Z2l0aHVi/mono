# Textarea

[English](./textarea.md) | 简体中文

多行 textarea 输入组件，支持自动高度、清除按钮、prefix / suffix slot、外观变体与表单校验。

## 示例

### 基础用法

通过 `rows`（默认 3 行）设置初始可见行数，并用 `placeholder` 显示空值占位提示。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col gap-3">
      <web-ui-textarea placeholder="默认三行"></web-ui-textarea>
      <web-ui-textarea rows={6} placeholder="六行高"></web-ui-textarea>
      <web-ui-textarea aria-label="已填写的多行文本" rows={3} value="已经写好的内容"></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <web-ui-textarea placeholder="默认三行"></web-ui-textarea>
    <web-ui-textarea :rows="6" placeholder="六行高"></web-ui-textarea>
    <web-ui-textarea aria-label="已填写的多行文本" :rows="3" value="已经写好的内容"></web-ui-textarea>
  </div>
</template>
```

### 自动调整尺寸

通过 `autosize` 让高度随内容自动伸展，并用 `max-height` 限制最大高度。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col gap-3">
      <web-ui-textarea autosize full placeholder="输入多行内容，高度随内容增长"></web-ui-textarea>
      <web-ui-textarea autosize full max-height={120} placeholder="超过 120px 之后在框内滚动"></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <web-ui-textarea autosize full placeholder="输入多行内容，高度随内容增长"></web-ui-textarea>
    <web-ui-textarea autosize full :max-height="120" placeholder="超过 120px 之后在框内滚动"></web-ui-textarea>
  </div>
</template>
```

### 前缀和后缀

通过 `prefix` 与 `suffix` slot 在首行左右两侧放置 `web-ui-button`，自由组合图标按钮与文字按钮、`ghost` 与 `secondary` 变体，构建贴近真实业务的微场景。

```tsx
import { lucideArrowRight, lucideClipboardPaste, lucideCopy, lucidePlus, lucideSparkles } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [prompt, setPrompt] = useState('')
  const [note, setNote] = useState('待整理会议纪要')
  const [draft, setDraft] = useState('这段文案适合放在产品发布页首屏。')
  const [status, setStatus] = useState('')

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Ghost 图标 + Ghost 图标 · AI 对话输入</span>
        <web-ui-textarea
          full
          clearable
          rows={2}
          aria-label="AI 对话输入"
          value={prompt}
          placeholder="输入提示词，或点击右侧润色..."
          onInput={event => setPrompt(event.currentTarget.value)}
        >
          <web-ui-button
            slot="prefix"
            icon
            variant="ghost"
            size="24px"
            className="-ml-1 -my-0.5"
            aria-label="添加附件"
            onClick={() => setStatus('已打开附件选择器')}
          >
            <web-ui-icon icon={lucidePlus} size={14}></web-ui-icon>
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            icon
            variant="ghost"
            size="24px"
            className="-mr-1 -my-0.5"
            aria-label="AI 润色"
            onClick={() => {
              setPrompt('请帮我把这段话改写得更简洁、有力量。')
              setStatus('已填入润色指令')
            }}
          >
            <web-ui-icon icon={lucideSparkles} size={14}></web-ui-icon>
          </web-ui-button>
        </web-ui-textarea>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Secondary 图标 + Secondary 文字 · 快捷备注</span>
        <web-ui-textarea
          full
          rows={2}
          aria-label="快捷备注"
          value={note}
          placeholder="写下你的想法..."
          onInput={event => setNote(event.currentTarget.value)}
        >
          <web-ui-button
            slot="prefix"
            icon
            variant="secondary"
            size="24px"
            className="-ml-1 -my-0.5"
            aria-label="粘贴内容"
            onClick={() => {
              setNote(prev => (prev ? `${prev} · 已粘贴` : '来自剪贴板的备注'))
              setStatus('已插入粘贴内容')
            }}
          >
            <web-ui-icon icon={lucideClipboardPaste} size={14}></web-ui-icon>
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            variant="secondary"
            size="24px"
            className="-mr-1 -my-0.5"
            onClick={() => setStatus(`已保存备注（${note.length} 字）`)}
          >
            保存
          </web-ui-button>
        </web-ui-textarea>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Ghost 文字 + Ghost 图标 · 文案校对</span>
        <web-ui-textarea
          full
          rows={2}
          aria-label="文案校对"
          value={draft}
          placeholder="输入待校对文案..."
          onInput={event => setDraft(event.currentTarget.value)}
        >
          <web-ui-button
            slot="prefix"
            variant="ghost"
            size="24px"
            className="-ml-1 -my-0.5"
            onClick={() => setStatus('已切换为中文校对模式')}
          >
            中文
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            icon
            variant="ghost"
            size="24px"
            className="-mr-1 -my-0.5"
            aria-label="复制文案"
            onClick={() => setStatus(`已复制 ${draft.length} 字文案`)}
          >
            <web-ui-icon icon={lucideCopy} size={14}></web-ui-icon>
          </web-ui-button>
        </web-ui-textarea>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Secondary 文字 + Secondary 图标 · 模板发送</span>
        <web-ui-textarea full rows={2} aria-label="模板发送" placeholder="输入内容或从模板开始...">
          <web-ui-button
            slot="prefix"
            variant="secondary"
            size="24px"
            className="-ml-1 -my-0.5"
            onClick={() => setStatus('已加载回复模板')}
          >
            模板
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            icon
            variant="secondary"
            size="24px"
            className="-mr-1 -my-0.5"
            aria-label="发送"
            onClick={() => setStatus('已发送消息')}
          >
            <web-ui-icon icon={lucideArrowRight} size={14}></web-ui-icon>
          </web-ui-button>
        </web-ui-textarea>
      </div>

      {status ? <output className="text-xs text-(--wui-color-text-secondary)">最近操作：{status}</output> : null}
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-4">
    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Ghost 图标 + Ghost 图标 · AI 对话输入</span>
      <web-ui-textarea
        full
        clearable
        :rows="2"
        aria-label="AI 对话输入"
        :value="prompt"
        placeholder="输入提示词，或点击右侧润色..."
        @input="prompt = $event.currentTarget.value"
      >
        <web-ui-button
          slot="prefix"
          icon
          variant="ghost"
          size="24px"
          class="-ml-1 -my-0.5"
          aria-label="添加附件"
          @click="status = '已打开附件选择器'"
        >
          <web-ui-icon :icon="lucidePlus" :size="14"></web-ui-icon>
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          icon
          variant="ghost"
          size="24px"
          class="-mr-1 -my-0.5"
          aria-label="AI 润色"
          @click="applyPolish"
        >
          <web-ui-icon :icon="lucideSparkles" :size="14"></web-ui-icon>
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Secondary 图标 + Secondary 文字 · 快捷备注</span>
      <web-ui-textarea
        full
        :rows="2"
        aria-label="快捷备注"
        :value="note"
        placeholder="写下你的想法..."
        @input="note = $event.currentTarget.value"
      >
        <web-ui-button
          slot="prefix"
          icon
          variant="secondary"
          size="24px"
          class="-ml-1 -my-0.5"
          aria-label="粘贴内容"
          @click="pasteNote"
        >
          <web-ui-icon :icon="lucideClipboardPaste" :size="14"></web-ui-icon>
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          variant="secondary"
          size="24px"
          class="-mr-1 -my-0.5"
          @click="status = `已保存备注（${note.length} 字）`"
        >
          保存
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Ghost 文字 + Ghost 图标 · 文案校对</span>
      <web-ui-textarea
        full
        :rows="2"
        aria-label="文案校对"
        :value="draft"
        placeholder="输入待校对文案..."
        @input="draft = $event.currentTarget.value"
      >
        <web-ui-button
          slot="prefix"
          variant="ghost"
          size="24px"
          class="-ml-1 -my-0.5"
          @click="status = '已切换为中文校对模式'"
        >
          中文
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          icon
          variant="ghost"
          size="24px"
          class="-mr-1 -my-0.5"
          aria-label="复制文案"
          @click="status = `已复制 ${draft.length} 字文案`"
        >
          <web-ui-icon :icon="lucideCopy" :size="14"></web-ui-icon>
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Secondary 文字 + Secondary 图标 · 模板发送</span>
      <web-ui-textarea full :rows="2" aria-label="模板发送" placeholder="输入内容或从模板开始...">
        <web-ui-button
          slot="prefix"
          variant="secondary"
          size="24px"
          class="-ml-1 -my-0.5"
          @click="status = '已加载回复模板'"
        >
          模板
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          icon
          variant="secondary"
          size="24px"
          class="-mr-1 -my-0.5"
          aria-label="发送"
          @click="status = '已发送消息'"
        >
          <web-ui-icon :icon="lucideArrowRight" :size="14"></web-ui-icon>
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <output v-if="status" class="text-xs text-(--wui-color-text-secondary)">最近操作：{{ status }}</output>
  </div>
</template>

<script setup lang="ts">
import { lucideArrowRight, lucideClipboardPaste, lucideCopy, lucidePlus, lucideSparkles } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const prompt = ref('')
const note = ref('待整理会议纪要')
const draft = ref('这段文案适合放在产品发布页首屏。')
const status = ref('')

function applyPolish() {
  prompt.value = '请帮我把这段话改写得更简洁、有力量。'
  status.value = '已填入润色指令'
}

function pasteNote() {
  note.value = note.value ? `${note.value} · 已粘贴` : '来自剪贴板的备注'
  status.value = '已插入粘贴内容'
}
</script>
```

### 受控值与字符计数

通过 `value` 与 `input` 受控同步输入内容，配合 `maxlength` 在页面中计算字符计数。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [value, setValue] = useState('')
  const [committed, setCommitted] = useState('')

  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-textarea
        full
        clearable
        rows={4}
        maxlength={20}
        value={value}
        placeholder="最多 20 字，输入后失焦即提交"
        onInput={event => setValue(event.currentTarget.value)}
        onChange={event => setCommitted(event.currentTarget.value)}
      ></web-ui-textarea>
      <div className="flex items-center gap-3 text-sm text-(--wui-color-text-secondary)">
        <output>
          input：{value.length} / 20 · change：{committed ? `${committed.length} 字` : '(未提交)'}
        </output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-textarea
      full
      clearable
      :rows="4"
      :maxlength="20"
      :value="value"
      placeholder="最多 20 字，输入后失焦即提交"
      @input="value = $event.currentTarget.value"
      @change="committed = $event.currentTarget.value"
    ></web-ui-textarea>
    <div class="flex items-center gap-3 text-sm text-(--wui-color-text-secondary)">
      <output>input：{{ value.length }} / 20 · change：{{ committed ? `${committed.length} 字` : '(未提交)' }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const value = ref('')
const committed = ref('')
</script>
```

### 清除按钮

通过 `clearable` 显示与首行对齐的清除按钮，并用 `full` 撑满父容器宽度。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-textarea full clearable aria-label="可清除的多行文本" value="这一段可以一次清掉"></web-ui-textarea>
      <web-ui-textarea full clearable placeholder="空值时没有清除按钮"></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-textarea full clearable aria-label="可清除的多行文本" value="这一段可以一次清掉"></web-ui-textarea>
    <web-ui-textarea full clearable placeholder="空值时没有清除按钮"></web-ui-textarea>
  </div>
</template>
```

### 禁用和只读

对比 `disabled`（不可编辑但保留右下角拖拽调高）与 `readonly`（可读、可复制、可拖拽高度但不可编辑）。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-textarea full disabled aria-label="禁用的多行文本" value="禁用：读得到，改不动"></web-ui-textarea>
      <web-ui-textarea
        full
        readonly
        clearable
        aria-label="只读的多行文本"
        value="只读：清除按钮已收起"
      ></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-textarea full disabled aria-label="禁用的多行文本" value="禁用：读得到，改不动"></web-ui-textarea>
    <web-ui-textarea full readonly clearable aria-label="只读的多行文本" value="只读：清除按钮已收起"></web-ui-textarea>
  </div>
</template>
```

### 外观变体

通过 `variant` 在 `glass`、`secondary` 与 `ghost` 间切换表面样式。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-textarea full variant="glass" placeholder="Glass（默认）"></web-ui-textarea>
      <web-ui-textarea full variant="secondary" placeholder="Secondary 浅灰填充"></web-ui-textarea>
      <web-ui-textarea
        full
        variant="ghost"
        aria-label="Ghost 多行文本"
        rows={3}
        value="Ghost 无边框形态，容器由外层负责"
      ></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-textarea full variant="glass" placeholder="Glass（默认）"></web-ui-textarea>
    <web-ui-textarea full variant="secondary" placeholder="Secondary 浅灰填充"></web-ui-textarea>
    <web-ui-textarea
      full
      variant="ghost"
      aria-label="Ghost 多行文本"
      :rows="3"
      value="Ghost 无边框形态，容器由外层负责"
    ></web-ui-textarea>
  </div>
</template>
```

### 表单值

通过 `name` 提交输入内容，并由宿主 `<form>` 执行 `required` 与 `minlength` 校验。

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
          if (typeof value === 'string') fields.push(`${name}=${value.replace(/\n/g, '\\n')}`)
        }
        setSubmitted(fields.join(' · ') || '(没有字段)')
      }}
    >
      <web-ui-textarea
        name="notes"
        rows={3}
        required
        minlength={10}
        placeholder="备注：必填，至少 10 字"
      ></web-ui-textarea>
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
    <web-ui-textarea
      name="notes"
      :rows="3"
      required
      :minlength="10"
      placeholder="备注：必填，至少 10 字"
    ></web-ui-textarea>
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
    if (typeof value === 'string') fields.push(`${name}=${value.replace(/\n/g, '\\n')}`)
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

通过 `focus()`、`blur()` 与 `select()` 直接操作内部原生 textarea。

```tsx
import type { WebUiTextarea } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiTextarea>(null)

  return (
    <div className="flex flex-col gap-3">
      <web-ui-textarea
        aria-label="待全选的多行文本"
        ref={fieldRef}
        rows={3}
        value="全选之后可以直接输入替换"
      ></web-ui-textarea>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button onClick={() => fieldRef.current?.focus()}>聚焦</web-ui-button>
        <web-ui-button onClick={() => fieldRef.current?.select()}>全选</web-ui-button>
        <web-ui-button onClick={() => fieldRef.current?.blur()}>失焦</web-ui-button>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <web-ui-textarea
      aria-label="待全选的多行文本"
      ref="field"
      :rows="3"
      value="全选之后可以直接输入替换"
    ></web-ui-textarea>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button @click="field?.focus()">聚焦</web-ui-button>
      <web-ui-button @click="field?.select()">全选</web-ui-button>
      <web-ui-button @click="field?.blur()">失焦</web-ui-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiTextarea } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiTextarea>('field')
</script>
```

### CSS 变量

通过 `--wui-textarea-width` 与 `--wui-textarea-clear-color` 自定义输入区宽度与清除按钮颜色。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-full flex-wrap items-start gap-3">
      <web-ui-textarea
        clearable
        aria-label="较宽的多行文本"
        value="宽一档、清除色改 danger"
        className="max-w-full [--wui-textarea-width:280px] [--wui-textarea-clear-color:var(--wui-color-danger)]"
      ></web-ui-textarea>
      <web-ui-textarea
        clearable
        aria-label="较窄的多行文本"
        value="窄一档"
        className="[--wui-textarea-width:120px]"
      ></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-full flex-wrap items-start gap-3">
    <web-ui-textarea
      clearable
      aria-label="较宽的多行文本"
      value="宽一档、清除色改 danger"
      class="max-w-full [--wui-textarea-width:280px] [--wui-textarea-clear-color:var(--wui-color-danger)]"
    ></web-ui-textarea>
    <web-ui-textarea
      clearable
      aria-label="较窄的多行文本"
      value="窄一档"
      class="[--wui-textarea-width:120px]"
    ></web-ui-textarea>
  </div>
</template>
```

### 自定义尺寸

通过 `--wui-textarea-clear-size`（默认 20px）缩放清除按钮及其图标尺寸。

```tsx
export default function Demo() {
  return (
    <web-ui-textarea
      clearable
      value="Hello"
      aria-label="Text"
      style={{ '--wui-textarea-clear-size': '24px' }}
    ></web-ui-textarea>
  )
}
```

```vue
<template>
  <web-ui-textarea clearable value="Hello" aria-label="Text" style="--wui-textarea-clear-size: 24px"></web-ui-textarea>
</template>
```

## API

### 属性

| 名称               | 说明                                                                                          | 类型                                | 默认值    |
| ------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------- | --------- |
| `placeholder`      | 占位文本。                                                                                    | `string`                            | `''`      |
| `name`             | 表单字段名。                                                                                  | `string`                            | `''`      |
| `disabled`         | 禁用状态。                                                                                    | `boolean`                           | `false`   |
| `readonly`         | 只读状态。                                                                                    | `boolean`                           | `false`   |
| `required`         | 必填校验。                                                                                    | `boolean`                           | `false`   |
| `full`             | 占满父容器宽度。                                                                              | `boolean`                           | `false`   |
| `clearable`        | 有值且未设置 `disabled` 或 `readonly` 时显示清除按钮。                                        | `boolean`                           | `false`   |
| `aria-clear-label` | 清除按钮的无障碍名称；未设置时回退内置英文文案（`Clear`）。                                   | `string`                            | `''`      |
| `variant`          | 外观变体：`glass`（玻璃）、`secondary`（浅灰填充）、`ghost`（透明无框，保留内边距与焦点环）。 | `'glass' \| 'secondary' \| 'ghost'` | `'glass'` |
| `rows`             | 显示行数，也是自动高度的起点。                                                                | `number`                            | `3`       |
| `minlength`        | 最小长度校验。                                                                                | `number \| undefined`               | —         |
| `maxlength`        | 最大长度校验。                                                                                | `number \| undefined`               | —         |
| `autosize`         | 自动调整高度，同时隐藏自绘拖拽柄。                                                            | `boolean`                           | `false`   |
| `no-resizable`     | 隐藏右下角自绘拖拽柄，禁用手动垂直拖拽调高。                                                  | `boolean`                           | `false`   |
| `max-height`       | 自动高度上限（px），仅在 `autosize` 开启时生效，0 表示不限制。                                | `number`                            | `0`       |
| `aria-label`       | 无障碍标签。                                                                                  | `string \| null`                    | `null`    |
| `aria-labelledby`  | 无障碍标签引用。                                                                              | `string \| undefined`               | —         |
| `value`            | 输入值，也是表单提交值。                                                                      | `string`                            | `''`      |

### 事件

| 名称     | 说明                                                     |
| -------- | -------------------------------------------------------- |
| `input`  | 每次输入派发。                                           |
| `change` | 值改动后失焦时由内部原生控件转发一次。                   |
| `focus`  | 内部原生控件的 `focus`，组合但不冒泡：宿主上要捕获监听。 |
| `blur`   | 内部原生控件的 `blur`，与 `focus` 同一条路径。           |

### Slot

| 名称     | 说明                                            |
| -------- | ----------------------------------------------- |
| `prefix` | textarea 左侧的图标或文字，与首行对齐。         |
| `suffix` | textarea 右侧的图标或文字；清除按钮画在它之前。 |

### 方法

| 名称              | 说明                                                         |
| ----------------- | ------------------------------------------------------------ |
| `focus(options?)` | 聚焦内部原生 textarea；`disabled` 时不产生效果。             |
| `blur()`          | 让内部原生 textarea 失焦。                                   |
| `select()`        | 全选当前值；`disabled` 时不产生效果，`readonly` 下仍然可用。 |

### 行为说明

宿主不可聚焦，也没有 Tab 位：Tab 与点击都把焦点交给原生 textarea，`focused` 属性反映焦点态并驱动焦点环。

`input` 原生冒泡且组合；`change` 由组件在宿主上补发一次 `composed` 事件。

清除按钮只派发 `input`，不派发 `change`。这一点与 `<web-ui-input>` 不同，只听 `change` 的调用方收不到这次清空。

`autosize` 独占高度，同时隐藏右下角自绘拖拽柄；设置 `no-resizable` 也可单独禁用手动拖拽。

`max-height` 仅在开启 `autosize` 时生效，用于封顶自动高度并在超出后框内滚动；手动拖拽不受 `max-height` 限制，向下可自由拉高，向上最小缩回至当前 `rows` 的自然高度。`0` 表示不限。

`required` / `minlength` / `maxlength` 的判定（`valueMissing` / `tooShort` / `tooLong`）交给宿主 `<form>`；`disabled` 与表单级禁用让校验一并失效。

`readonly` 同样让校验失效：`required readonly` 的空值拦不下提交。

`form.reset()` 按挂载时的初值回填。

`aria-labelledby` 的 IDREF 只在组件内部解析，指向宿主外部元素的写法取不到名字。用 `aria-label` 提供名称。

外层 `<label for>` 也接不上，宿主不是可被 `<label>` 关联的元素。

`prefix` 插槽里的可见文字不会成为控件的无障碍名称。

### 布局

宿主是块级盒，宽度取 `--wui-textarea-width`（`200px`），`full` 时铺满父容器；最小高度取 `--wui-control-size`（`36px`），圆角取 `calc(var(--wui-control-size) / 2)`（`18px`）；`variant="secondary"` 改用浅灰实体底色，`variant="ghost"` 去掉边框、背景与描边环。

未开 `autosize` 且未设置 `no-resizable` 时，右下角固定锚定自绘拖拽柄（不随 `suffix` 偏移，`disabled` 与 `readonly` 态均保留并允许垂直拖拽）。

文字取 `--wui-font-size`，行高取 `--wui-line-height-normal`；粗指针设备上字号不小于 16px，避免 iOS Safari 聚焦时缩放。占位文本与插槽内容取二级文本色。

清除按钮与首行对齐，在多行框里也贴着第一行。

### CSS 自定义属性

| 名称                         | 说明                                  | 默认值                           |
| ---------------------------- | ------------------------------------- | -------------------------------- |
| `--wui-textarea-width`       | 输入区宽度；`full` 时被 `100%` 接管。 | `200px`                          |
| `--wui-textarea-clear-color` | 清除按钮的颜色。                      | `var(--wui-color-text-tertiary)` |
| `--wui-color-caret`          | 文本输入光标颜色。                    | `var(--wui-color-accent)`        |

## FAQ

### 为什么点击清除按钮没有触发 change 事件？

点击清除按钮清空内容时只派发 `input`，不派发 `change`。如果业务逻辑需要响应清空操作，请监听 `input` 事件。

### max-height 与 autosize 如何配合？

`autosize` 会让高度随内容自适应并隐藏自绘拖拽柄。`max-height`（单位 px，`0` 表示不限）仅在开启 `autosize` 时生效，作为自动增高的上限并在超出后内部滚动；关闭 `autosize` 时手动拖拽不受 `max-height` 限制，最小高度下限为当前 `rows` 的自然高度。

### 如何为 Textarea 设置无障碍名称？

请在 `<web-ui-textarea>` 上直接设置 `aria-label`。外部 `<label for>` 无法与宿主关联，`aria-labelledby` 无法跨 shadow root 解析外部元素 ID，`prefix` slot 中的文本也不会成为控件的无障碍名称。

### readonly 对表单校验和清除按钮有什么影响？

设置 `readonly` 后，清除按钮会隐藏且表单校验失效（空的 `required readonly` 不会拦截提交），但文本仍可读、可全选复制，且在非 `autosize` 模式下仍可拖拽调整高度。
