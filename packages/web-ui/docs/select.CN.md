# Select

[English](./select.md) | 简体中文

下拉选择控件，支持自定义 trigger、键盘导航、表单集成与 Portal 渲染。

## 示例

### 基础用法

通过 `value` 与 `change` 同步选中值，空值时显示 `placeholder`，并支持 `disabled` 禁用整个控件。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [framework, setFramework] = useState('vue')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-select
        aria-label="前端框架"
        value={framework}
        placeholder="请选择框架"
        onChange={event => setFramework(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="svelte" label="Svelte"></web-ui-option>
      </web-ui-select>
      <div className="flex items-center gap-3">
        <web-ui-button onClick={() => setFramework('')}>清除</web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">当前值：{framework || '（空）'}</output>
      </div>
      <web-ui-select aria-label="禁用状态示例" placeholder="禁用状态" disabled>
        <web-ui-option value="a" label="不可选"></web-ui-option>
      </web-ui-select>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-select
      aria-label="前端框架"
      :value="framework"
      placeholder="请选择框架"
      @change="framework = $event.currentTarget.value"
    >
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="svelte" label="Svelte"></web-ui-option>
    </web-ui-select>
    <div class="flex items-center gap-3">
      <web-ui-button @click="framework = ''">清除</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">当前值：{{ framework || '（空）' }}</output>
    </div>
    <web-ui-select aria-label="禁用状态示例" placeholder="禁用状态" disabled>
      <web-ui-option value="a" label="不可选"></web-ui-option>
    </web-ui-select>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const framework = ref('vue')
</script>
```

### Option 装饰

通过 `<web-ui-option>` 的 `prefix` / `suffix` slot 添加图标与说明，并用 `disabled` 禁用单个选项。

```tsx
import { lucideFileText, lucideFilm, lucideImage } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-select aria-label="选择附件类型" placeholder="选择附件类型">
      <web-ui-option value="doc" label="文档">
        <web-ui-icon slot="prefix" icon={lucideFileText} size={14}></web-ui-icon>
        <span slot="suffix" className="text-xs text-(--wui-color-text-secondary)">
          PDF
        </span>
      </web-ui-option>
      <web-ui-option value="image" label="图片">
        <web-ui-icon slot="prefix" icon={lucideImage} size={14}></web-ui-icon>
        <span slot="suffix" className="text-xs text-(--wui-color-text-secondary)">
          PNG
        </span>
      </web-ui-option>
      <web-ui-option value="video" label="视频（暂不可用）" disabled>
        <web-ui-icon slot="prefix" icon={lucideFilm} size={14}></web-ui-icon>
        <span slot="suffix" className="text-xs text-(--wui-color-text-secondary)">
          MP4
        </span>
      </web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select aria-label="选择附件类型" placeholder="选择附件类型">
    <web-ui-option value="doc" label="文档">
      <web-ui-icon slot="prefix" :icon="lucideFileText" :size="14"></web-ui-icon>
      <span slot="suffix" class="text-xs text-(--wui-color-text-secondary)">PDF</span>
    </web-ui-option>
    <web-ui-option value="image" label="图片">
      <web-ui-icon slot="prefix" :icon="lucideImage" :size="14"></web-ui-icon>
      <span slot="suffix" class="text-xs text-(--wui-color-text-secondary)">PNG</span>
    </web-ui-option>
    <web-ui-option value="video" label="视频（暂不可用）" disabled>
      <web-ui-icon slot="prefix" :icon="lucideFilm" :size="14"></web-ui-icon>
      <span slot="suffix" class="text-xs text-(--wui-color-text-secondary)">MP4</span>
    </web-ui-option>
  </web-ui-select>
</template>

<script setup lang="ts">
import { lucideFileText, lucideFilm, lucideImage } from '@greypan/web-ui/icons'
</script>
```

### 自定义 trigger slot

使用 `trigger` slot 替换默认 trigger 文本，同时保留内置箭头与开合行为。

```tsx
import { lucideGlobe } from '@greypan/web-ui/icons'
import { useState } from 'react'

const LABELS: Record<string, string> = { zh: '中文', en: 'English', ja: '日本語' }

export default function Demo() {
  const [lang, setLang] = useState('en')

  return (
    <web-ui-select value={lang} aria-label="选择语言" onChange={event => setLang(event.currentTarget.value)}>
      <div slot="trigger" className="flex items-center gap-1.5">
        <web-ui-icon icon={lucideGlobe}></web-ui-icon>
        <span className="text-sm">{LABELS[lang] ?? '选择语言'}</span>
      </div>
      <web-ui-option value="zh" label="中文"></web-ui-option>
      <web-ui-option value="en" label="English"></web-ui-option>
      <web-ui-option value="ja" label="日本語"></web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select :value="lang" aria-label="选择语言" @change="lang = $event.currentTarget.value">
    <div slot="trigger" class="flex items-center gap-1.5">
      <web-ui-icon :icon="lucideGlobe"></web-ui-icon>
      <span class="text-sm">{{ LABELS[lang] ?? '选择语言' }}</span>
    </div>
    <web-ui-option value="zh" label="中文"></web-ui-option>
    <web-ui-option value="en" label="English"></web-ui-option>
    <web-ui-option value="ja" label="日本語"></web-ui-option>
  </web-ui-select>
</template>

<script setup lang="ts">
import { lucideGlobe } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const LABELS: Record<string, string> = { zh: '中文', en: 'English', ja: '日本語' }
const lang = ref('en')
</script>
```

### 触发方式

通过 `trigger` 组合 `click`、`hover`、`focus` 或 `none` 触发方式，并用 `show-delay` / `hide-delay` 控制悬停延迟。

```tsx
import type { WebUiSelect } from '@greypan/web-ui'
import { useRef, useState } from 'react'

export default function Demo() {
  const picker = useRef<WebUiSelect>(null)
  const [last, setLast] = useState('—')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-select
        ref={picker}
        trigger="none"
        placeholder="none 模式"
        aria-label="none 模式"
        onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}
      >
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
      <div className="flex flex-wrap items-center gap-2">
        <web-ui-button size="28" variant="secondary" onClick={() => picker.current?.show()}>
          show()
        </web-ui-button>
        <web-ui-button size="28" variant="secondary" onClick={() => picker.current?.hide()}>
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
  <div class="flex flex-col items-start gap-3">
    <web-ui-select
      ref="picker"
      trigger="none"
      placeholder="none 模式"
      aria-label="none 模式"
      @open-change="last = $event.detail.open ? 'true' : 'false'"
    >
      <web-ui-option value="a" label="选项 A"></web-ui-option>
      <web-ui-option value="b" label="选项 B"></web-ui-option>
    </web-ui-select>
    <div class="flex flex-wrap items-center gap-2">
      <web-ui-button size="28" variant="secondary" @click="picker?.show()">show()</web-ui-button>
      <web-ui-button size="28" variant="secondary" @click="picker?.hide()">hide()</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">最近一次 detail.open = {{ last }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiSelect } from '@greypan/web-ui'
import { ref, useTemplateRef } from 'vue'

const picker = useTemplateRef<WebUiSelect>('picker')
const last = ref('—')
</script>
```

### open-change 通知

通过 `open-change` 监听面板开合变化，并使用 `open` 或 `show()` / `hide()` 控制显示状态。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [count, setCount] = useState(0)
  const [last, setLast] = useState('-')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-select
        aria-label="打开或关闭面板"
        placeholder="打开或关闭面板"
        onopen-change={event => {
          setCount(value => value + 1)
          setLast(event.detail.open ? 'true' : 'false')
        }}
      >
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
      <output className="text-sm text-(--wui-color-text-secondary)">
        open-change：{count} 次 · 最后一次 detail.open = {last}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-select aria-label="打开或关闭面板" placeholder="打开或关闭面板" @open-change="onOpenChange">
      <web-ui-option value="a" label="选项 A"></web-ui-option>
      <web-ui-option value="b" label="选项 B"></web-ui-option>
    </web-ui-select>
    <output class="text-sm text-(--wui-color-text-secondary)">
      open-change：{{ count }} 次 · 最后一次 detail.open = {{ last }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEvent, WebUiSelect } from '@greypan/web-ui'
import { ref } from 'vue'

const count = ref(0)
const last = ref('-')

function onOpenChange(event: WebUiEvent<WebUiSelect, 'open-change'>) {
  count.value += 1
  last.value = event.detail.open ? 'true' : 'false'
}
</script>
```

### 图标触发器

通过 `icon` 属性渲染仅含图标与右侧箭头的紧凑 trigger。

```tsx
import { lucideLayoutGrid, lucideList, lucideSettings } from '@greypan/web-ui/icons'
import { useState } from 'react'

const ICONS = { grid: lucideLayoutGrid, list: lucideList, settings: lucideSettings } as const
type ViewMode = keyof typeof ICONS

export default function Demo() {
  const [view, setView] = useState<ViewMode>('grid')

  return (
    <web-ui-select
      icon
      aria-label="View mode"
      value={view}
      onChange={event => {
        const next = event.currentTarget.value
        if (next in ICONS) setView(next as ViewMode)
      }}
    >
      <web-ui-icon slot="trigger" icon={ICONS[view]} size={18}></web-ui-icon>
      <web-ui-option value="grid" label="Grid"></web-ui-option>
      <web-ui-option value="list" label="List"></web-ui-option>
      <web-ui-option value="settings" label="Settings"></web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select icon aria-label="View mode" :value="view" @change="pick($event.currentTarget.value)">
    <web-ui-icon slot="trigger" :icon="ICONS[view]" :size="18"></web-ui-icon>
    <web-ui-option value="grid" label="Grid"></web-ui-option>
    <web-ui-option value="list" label="List"></web-ui-option>
    <web-ui-option value="settings" label="Settings"></web-ui-option>
  </web-ui-select>
</template>

<script setup lang="ts">
import { lucideLayoutGrid, lucideList, lucideSettings } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const ICONS = { grid: lucideLayoutGrid, list: lucideList, settings: lucideSettings }
type ViewMode = keyof typeof ICONS

const view = ref<ViewMode>('grid')

function pick(value: string) {
  if (value in ICONS) view.value = value as ViewMode
}
</script>
```

### 表单值

通过 `name` 将选中值提交到 `FormData`，支持 `required` 校验与 `form.reset()` 重置。

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')

  return (
    <form
      ref={formRef}
      className="flex flex-col items-start gap-3"
      onSubmit={event => {
        event.preventDefault()
        const framework = new FormData(event.currentTarget).get('framework')
        setSubmitted(typeof framework === 'string' ? framework : '')
      }}
    >
      <web-ui-select aria-label="前端框架" name="framework" required placeholder="请选择框架">
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="svelte" label="Svelte"></web-ui-option>
      </web-ui-select>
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
          {submitted === '' ? '尚未提交' : `framework=${submitted}`}
        </output>
      </div>
    </form>
  )
}
```

```vue
<template>
  <form ref="form" class="flex flex-col items-start gap-3" @submit="onSubmit">
    <web-ui-select aria-label="前端框架" name="framework" required placeholder="请选择框架">
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="svelte" label="Svelte"></web-ui-option>
    </web-ui-select>
    <div class="flex items-center gap-3">
      <web-ui-button type="submit">提交</web-ui-button>
      <web-ui-button @click="reset">重置</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">
        {{ submitted === '' ? '尚未提交' : `framework=${submitted}` }}
      </output>
    </div>
  </form>
</template>

<script setup lang="ts">
import { useTemplateRef, ref } from 'vue'

const submitted = ref('')
const form = useTemplateRef('form')

function onSubmit(event: Event) {
  event.preventDefault()
  const framework = new FormData(event.currentTarget as HTMLFormElement).get('framework')
  submitted.value = typeof framework === 'string' ? framework : ''
}

function reset() {
  form.value?.reset()
  submitted.value = ''
}
</script>
```

### Portal 渲染

添加 `portal` 将下拉面板渲染到主题 overlay 容器中，避免被祖先元素的 `overflow` 裁切。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="flex h-24 flex-col items-start gap-2 overflow-hidden rounded-lg border border-(--wui-color-border) p-3">
        <span className="text-xs text-(--wui-color-text-secondary)">默认：panel 被容器裁掉</span>
        <web-ui-select aria-label="默认容器裁剪示例" placeholder="默认">
          <web-ui-option value="a" label="选项 A"></web-ui-option>
          <web-ui-option value="b" label="选项 B"></web-ui-option>
        </web-ui-select>
      </div>
      <div className="flex h-24 flex-col items-start gap-2 overflow-hidden rounded-lg border border-(--wui-color-border) p-3">
        <span className="text-xs text-(--wui-color-text-secondary)">portal：panel 完整显示</span>
        <web-ui-select aria-label="Portal 渲染示例" portal placeholder="portal">
          <web-ui-option value="a" label="选项 A"></web-ui-option>
          <web-ui-option value="b" label="选项 B"></web-ui-option>
        </web-ui-select>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-start gap-4">
    <div class="flex h-24 flex-col items-start gap-2 overflow-hidden rounded-lg border border-(--wui-color-border) p-3">
      <span class="text-xs text-(--wui-color-text-secondary)">默认：panel 被容器裁掉</span>
      <web-ui-select aria-label="默认容器裁剪示例" placeholder="默认">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
    </div>
    <div class="flex h-24 flex-col items-start gap-2 overflow-hidden rounded-lg border border-(--wui-color-border) p-3">
      <span class="text-xs text-(--wui-color-text-secondary)">portal：panel 完整显示</span>
      <web-ui-select aria-label="Portal 渲染示例" portal placeholder="portal">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
    </div>
  </div>
</template>
```

### 外观变体

通过 `variant` 在 `glass`、`secondary` 与 `ghost` 间切换 trigger 外观，下拉面板始终保持玻璃态。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-select aria-label="Glass 变体" variant="glass" placeholder="Glass（默认）">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="Secondary 变体" variant="secondary" placeholder="Secondary 浅灰">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="Ghost 变体" variant="ghost" placeholder="Ghost 无框">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-select aria-label="Glass 变体" variant="glass" placeholder="Glass（默认）">
      <web-ui-option value="a" label="选项 A"></web-ui-option>
      <web-ui-option value="b" label="选项 B"></web-ui-option>
    </web-ui-select>
    <web-ui-select aria-label="Secondary 变体" variant="secondary" placeholder="Secondary 浅灰">
      <web-ui-option value="a" label="选项 A"></web-ui-option>
      <web-ui-option value="b" label="选项 B"></web-ui-option>
    </web-ui-select>
    <web-ui-select aria-label="Ghost 变体" variant="ghost" placeholder="Ghost 无框">
      <web-ui-option value="a" label="选项 A"></web-ui-option>
      <web-ui-option value="b" label="选项 B"></web-ui-option>
    </web-ui-select>
  </div>
</template>
```

### 触发器对齐

通过 `align` 设置 trigger 内容的水平对齐方式（`left`、`center` 或 `right`）。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-select aria-label="左对齐" variant="ghost" align="left" placeholder="靠左（默认）">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="居中对齐" variant="ghost" align="center" placeholder="居中对齐">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="右对齐" variant="ghost" align="right" placeholder="靠右紧靠箭头">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-select aria-label="左对齐" variant="ghost" align="left" placeholder="靠左（默认）">
      <web-ui-option value="a" label="选项 A"></web-ui-option>
      <web-ui-option value="b" label="选项 B"></web-ui-option>
    </web-ui-select>
    <web-ui-select aria-label="居中对齐" variant="ghost" align="center" placeholder="居中对齐">
      <web-ui-option value="a" label="选项 A"></web-ui-option>
      <web-ui-option value="b" label="选项 B"></web-ui-option>
    </web-ui-select>
    <web-ui-select aria-label="右对齐" variant="ghost" align="right" placeholder="靠右紧靠箭头">
      <web-ui-option value="a" label="选项 A"></web-ui-option>
      <web-ui-option value="b" label="选项 B"></web-ui-option>
    </web-ui-select>
  </div>
</template>
```

### 长列表滚动

选项超出默认 `280px` 最大高度后，下拉面板内部自动垂直滚动。

```tsx
const cities = [
  { value: 'beijing', label: '北京' },
  { value: 'shanghai', label: '上海' },
  { value: 'guangzhou', label: '广州' },
  { value: 'shenzhen', label: '深圳' },
  { value: 'hangzhou', label: '杭州' },
  { value: 'nanjing', label: '南京' },
  { value: 'suzhou', label: '苏州' },
  { value: 'chengdu', label: '成都' },
  { value: 'chongqing', label: '重庆' },
  { value: 'wuhan', label: '武汉' },
  { value: 'xian', label: '西安' },
  { value: 'xiamen', label: '厦门' },
  { value: 'qingdao', label: '青岛' },
  { value: 'dalian', label: '大连' }
]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-select aria-label="少量选项" placeholder="少量选项（无滚动条）">
        <web-ui-option value="beijing" label="北京"></web-ui-option>
        <web-ui-option value="shanghai" label="上海"></web-ui-option>
        <web-ui-option value="hangzhou" label="杭州"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="城市长列表" placeholder="选择城市（超出 280px 滚动）">
        {cities.map(city => (
          <web-ui-option key={city.value} value={city.value} label={city.label}></web-ui-option>
        ))}
      </web-ui-select>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-select aria-label="少量选项" placeholder="少量选项（无滚动条）">
      <web-ui-option value="beijing" label="北京"></web-ui-option>
      <web-ui-option value="shanghai" label="上海"></web-ui-option>
      <web-ui-option value="hangzhou" label="杭州"></web-ui-option>
    </web-ui-select>
    <web-ui-select aria-label="城市长列表" placeholder="选择城市（超出 280px 滚动）">
      <web-ui-option v-for="city in cities" :key="city.value" :value="city.value" :label="city.label"></web-ui-option>
    </web-ui-select>
  </div>
</template>

<script setup lang="ts">
const cities = [
  { value: 'beijing', label: '北京' },
  { value: 'shanghai', label: '上海' },
  { value: 'guangzhou', label: '广州' },
  { value: 'shenzhen', label: '深圳' },
  { value: 'hangzhou', label: '杭州' },
  { value: 'nanjing', label: '南京' },
  { value: 'suzhou', label: '苏州' },
  { value: 'chengdu', label: '成都' },
  { value: 'chongqing', label: '重庆' },
  { value: 'wuhan', label: '武汉' },
  { value: 'xian', label: '西安' },
  { value: 'xiamen', label: '厦门' },
  { value: 'qingdao', label: '青岛' },
  { value: 'dalian', label: '大连' }
]
</script>
```

## API

### 属性

| 名称               | 说明                                                                                              | 类型                                | 默认值           |
| ------------------ | ------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------- |
| `placeholder`      | 未选中时显示的占位文本。                                                                          | `string`                            | `''`             |
| `variant`          | 触发器表面变体：`glass`（玻璃）、`secondary`（浅灰填充）、`ghost`（透明无框带状态层）。           | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`        |
| `align`            | 触发器内容水平对齐方式：`left`（靠左，箭头在右）、`center`（整体居中）、`right`（靠右紧邻箭头）。 | `'left' \| 'center' \| 'right'`     | `'left'`         |
| `icon`             | 图标触发器形态：保留右侧箭头，将 `trigger` 插槽作为左侧图标区并贴合内容宽度。                     | `boolean`                           | `false`          |
| `trigger`          | 触发手势集合，空格或逗号分隔：`click`、`hover`、`focus`、`none`；读回为逗号分隔的规范串。         | `string`                            | `'click'`        |
| `show-delay`       | 悬停打开的延迟（毫秒）；只影响 hover 来源。                                                       | `number`                            | `200`            |
| `hide-delay`       | 悬停收起的延迟（毫秒）；只影响 hover 来源。                                                       | `number`                            | `100`            |
| `disabled`         | 禁用状态。                                                                                        | `boolean`                           | `false`          |
| `required`         | 必填校验。                                                                                        | `boolean`                           | `false`          |
| `portal`           | 在主题的 overlay 容器中渲染下拉面板。                                                             | `boolean`                           | `false`          |
| `placement`        | 下拉面板位置，默认贴着触发器左下角向下展开。                                                      | `Placement`                         | `'bottom-start'` |
| `no-scroll-lock`   | 打开时不锁定页面滚动。                                                                            | `boolean`                           | `false`          |
| `overlayContainer` | 显式指定面板挂载的 overlay 容器（property）。                                                     | `OverlayContainer`                  | —                |
| `name`             | 表单字段名。                                                                                      | `string`                            | `''`             |
| `aria-label`       | combobox 的可访问名称。                                                                           | `string \| null`                    | `null`           |
| `value`            | 选中值。                                                                                          | `string`                            | `''`             |
| `open`             | 声明式开关；直接写入静默，不派发 `open-change`。                                                  | `boolean`                           | `false`          |
| `isOpen`           | 当前是否打开（只读）。                                                                            | `boolean`                           | —                |

### 事件

| 名称          | 说明                                                                                    |
| ------------- | --------------------------------------------------------------------------------------- |
| `input`       | 用户选中某项后触发，`value` 为新值。                                                    |
| `change`      | 与 `input` 成对派发，一次选择各一次。                                                   |
| `open-change` | 手势或 `show()` / `hide()` 改变开合时派发，`detail.open` 是当前状态；写 `open` 不派发。 |

### Slot

| 名称      | 说明                                                                          |
| --------- | ----------------------------------------------------------------------------- |
| `trigger` | 自定义触发区域内容，替换默认标签；`icon` 形态下它是左侧图标区，箭头仍在右侧。 |
| `default` | 投影 `<web-ui-option>` 候选；其他节点同样算面板内容。                         |

### 方法

| 名称       | 说明                                                            |
| ---------- | --------------------------------------------------------------- |
| `show()`   | 打开面板并派发 `open-change`；`disabled` 或已打开时不产生效果。 |
| `hide()`   | 关闭面板并派发 `open-change`；已关闭时不产生效果。              |
| `toggle()` | 按当前 `open` 切换，并派发 `open-change`。                      |

### 行为说明

面板使用 `role="listbox"`，候选项使用 `role="option"`。当前非空 `value` 对应的选项设为 `aria-selected="true"`，`aria-disabled` 反映禁用状态。

非 Portal 模式下，键盘导航时 `aria-activedescendant` 指向当前选项；Portal 模式下不设置此属性。

面板能否打开看的是 `default` 插槽里还有没有内容可展示：没有内容时，点击、键盘手势与悬停都不展开。`show()` 与写 `open` 仍可空开；关闭态新增内容不会打开面板。面板打开期间最后一段内容消失时，立即收起，不播退场过渡。

关闭态的 Space / Enter / ArrowDown / ArrowUp 打开面板；`none` 下这些按键不再自动展开。展开态的 ArrowDown / ArrowUp、Home / End 与 typeahead 移动激活项，Enter / Space 选择并关闭，Escape 关闭。

`hover` 由指针进出开合；指针离开触发器与面板、启用 `focus` 时还需焦点离开，随后按 `hide-delay` 收起。`show-delay` / `hide-delay` 只作用于 hover 来源；点击、焦点与程序式调用都立即生效。外点仅关闭包含 `click` 的层，失焦仅关闭包含 `focus` 的层；Escape 关闭非 `none` 的层。

启用 `portal` 的面板在创建时读取宿主上的这些变量值；更新宿主后需重新打开面板才会生效。

### CSS 自定义属性

| 名称                      | 说明                 | 默认值  |
| ------------------------- | -------------------- | ------- |
| `--wui-select-max-width`  | 下拉框最大宽度       | `500px` |
| `--wui-select-max-height` | 下拉滚动区域最大高度 | `280px` |
| `--wui-overlay-min-width` | 下拉框最小宽度       | `200px` |
| `--wui-select-bg`         | 触发器背景色         | 随变体  |
| `--wui-select-bg-hover`   | 触发器悬停背景       | 随变体  |
| `--wui-select-bg-active`  | 触发器按下/打开背景  | 随变体  |

## FAQ

### 程序写入 value 或 open 会派发事件吗？

不会。程序直接写入 `value` 只更新选中态，不派发 `input` 或 `change`。同样，直接写入 `open` 是静默的，不派发 `open-change`；只有用户手势与 `show()` / `hide()` 会派发 `open-change`。

### trigger="none" 与悬停延迟如何与其他手势配合？

`none` 会禁用全部手势、点外关闭、Escape 以及关闭态下的键盘自动展开（方向键、Space、Enter、typeahead），仅能通过 `open` 或 `show()` / `hide()` 控制。`none` 与其他手势同时写时以 `none` 为准，并在开发期打印 warning。`show-delay` / `hide-delay` 仅作用于 hover 来源的开合，点击、焦点与程序式调用均立即生效。

### 使用 trigger slot 或 icon 模式时需要注意什么？

`trigger` slot 只替换标签区域，保留内置箭头与开合行为，且组件不会改写 slot 内容的字体、颜色或尺寸；若需跟随选中项变化，请由页面状态驱动 slot 内容。`icon` 模式下 trigger 不含文本，务必为 `<web-ui-select>` 设置 `aria-label`。

### form.reset() 会如何重置 Select？

调用 `form.reset()` 会将值恢复到挂载时的初始值；若初始为空，trigger 会随之回到 `placeholder`。
