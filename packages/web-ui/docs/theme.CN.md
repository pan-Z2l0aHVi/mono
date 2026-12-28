# Theme

[English](./theme.md) | 简体中文

主题提供者，在其子树内定义基础、颜色、层级、阴影与动效 token，并作为该子树的 overlay 容器。

## 示例

### 浅色和深色

通过 `appearance` 在同一页面并存渲染独立的 `light` 与 `dark` 主题作用域。

```tsx
const appearances = ['light', 'dark'] as const

const labels: Record<(typeof appearances)[number], string> = {
  light: '浅色作用域',
  dark: '暗色作用域'
}

export default function Demo() {
  return (
    <div className="flex flex-wrap gap-4">
      {appearances.map(item => (
        <web-ui-theme key={item} appearance={item}>
          <div className="w-64 rounded-2xl bg-(--wui-color-page) p-4 text-(--wui-color-text)">
            <p className="m-0 font-medium">{labels[item]}</p>
            <p className="m-0 mb-3 text-sm text-(--wui-color-text-secondary)">文本、次要文本与控件表面都取这一层的值</p>
            <div className="flex flex-wrap items-center gap-2">
              <web-ui-button variant="primary">主要</web-ui-button>
              <web-ui-button variant="secondary">次要</web-ui-button>
              <web-ui-switch checked aria-label={labels[item]}></web-ui-switch>
            </div>
          </div>
        </web-ui-theme>
      ))}
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-4">
    <web-ui-theme v-for="item in appearances" :key="item" :appearance="item">
      <div class="w-64 rounded-2xl bg-(--wui-color-page) p-4 text-(--wui-color-text)">
        <p class="m-0 font-medium">{{ labels[item] }}</p>
        <p class="m-0 mb-3 text-sm text-(--wui-color-text-secondary)">文本、次要文本与控件表面都取这一层的值</p>
        <div class="flex flex-wrap items-center gap-2">
          <web-ui-button variant="primary">主要</web-ui-button>
          <web-ui-button variant="secondary">次要</web-ui-button>
          <web-ui-switch checked :aria-label="labels[item]"></web-ui-switch>
        </div>
      </div>
    </web-ui-theme>
  </div>
</template>

<script setup lang="ts">
const appearances = ['light', 'dark'] as const

const labels: Record<(typeof appearances)[number], string> = {
  light: '浅色作用域',
  dark: '暗色作用域'
}
</script>
```

### 切换外观

将 `appearance` 绑定到页面状态，在当前作用域内切换 `light`、`dark` 与 `system`。

```tsx
import type { ThemeAppearance } from '@greypan/web-ui'
import { useState } from 'react'

const appearances: { label: string; value: ThemeAppearance }[] = [
  { label: '浅色', value: 'light' },
  { label: '暗色', value: 'dark' },
  { label: '跟随系统', value: 'system' }
]

export default function Demo() {
  const [appearance, setAppearance] = useState<ThemeAppearance>('light')

  return (
    <web-ui-theme appearance="dark">
      <div className="rounded-2xl bg-(--wui-color-page) p-4 text-(--wui-color-text)">
        <p className="m-0 mb-3 text-xs text-(--wui-color-text-secondary)">外层固定 dark，内层怎么切都动不了它</p>
        <web-ui-theme appearance={appearance}>
          <div className="w-full max-w-sm rounded-2xl border border-(--wui-color-border) bg-(--wui-color-page) p-4 text-(--wui-color-text)">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-sm text-(--wui-color-text-secondary)">appearance</span>
              <web-ui-segmented
                value={appearance}
                aria-label="示例作用域的外观"
                onInput={event => {
                  const next = appearances.find(item => item.value === event.currentTarget.value)
                  if (next) setAppearance(next.value)
                }}
              >
                {appearances.map(item => (
                  <web-ui-segmented-trigger key={item.value} value={item.value}>
                    {item.label}
                  </web-ui-segmented-trigger>
                ))}
              </web-ui-segmented>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <web-ui-input value="作用域内的输入框" aria-label="作用域内的输入框"></web-ui-input>
              <web-ui-button variant="primary">确认</web-ui-button>
            </div>
          </div>
        </web-ui-theme>
      </div>
    </web-ui-theme>
  )
}
```

```vue
<template>
  <web-ui-theme appearance="dark">
    <div class="rounded-2xl bg-(--wui-color-page) p-4 text-(--wui-color-text)">
      <p class="m-0 mb-3 text-xs text-(--wui-color-text-secondary)">外层固定 dark，内层怎么切都动不了它</p>
      <web-ui-theme :appearance="appearance">
        <div
          class="w-full max-w-sm rounded-2xl border border-(--wui-color-border) bg-(--wui-color-page) p-4 text-(--wui-color-text)"
        >
          <div class="mb-3 flex flex-wrap items-center gap-2">
            <span class="text-sm text-(--wui-color-text-secondary)">appearance</span>
            <web-ui-segmented
              :value="appearance"
              aria-label="示例作用域的外观"
              @input="pick($event.currentTarget.value)"
            >
              <web-ui-segmented-trigger v-for="item in appearances" :key="item.value" :value="item.value">
                {{ item.label }}
              </web-ui-segmented-trigger>
            </web-ui-segmented>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <web-ui-input value="作用域内的输入框" aria-label="作用域内的输入框"></web-ui-input>
            <web-ui-button variant="primary">确认</web-ui-button>
          </div>
        </div>
      </web-ui-theme>
    </div>
  </web-ui-theme>
</template>

<script setup lang="ts">
import type { ThemeAppearance } from '@greypan/web-ui'
import { ref } from 'vue'

const appearances: { label: string; value: ThemeAppearance }[] = [
  { label: '浅色', value: 'light' },
  { label: '暗色', value: 'dark' },
  { label: '跟随系统', value: 'system' }
]

const appearance = ref<ThemeAppearance>('light')

function pick(value: string) {
  const next = appearances.find(item => item.value === value)
  if (next) appearance.value = next.value
}
</script>
```

### 派生输出

通过只读的 `resolved-appearance` attribute 或 `resolvedAppearance` property 读取实时解析后的 `light` / `dark` 外观。

```tsx
import type { WebUiTheme } from '@greypan/web-ui'
import { useRef, useState } from 'react'

export default function Demo() {
  const theme = useRef<WebUiTheme>(null)
  const [report, setReport] = useState('还没读取')

  function inspect() {
    const el = theme.current
    if (!el) return
    const derived = el.resolvedAppearance
    const tampered = derived === 'dark' ? 'light' : 'dark'
    el.setAttribute('resolved-appearance', tampered)
    setReport(`解析结果 ${derived}；外部写入 ${tampered} 之后回读到 ${el.getAttribute('resolved-appearance')}`)
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-theme ref={theme} appearance="system">
        <web-ui-button onClick={inspect}>读取并尝试改写</web-ui-button>
      </web-ui-theme>
      <output className="text-sm text-(--wui-color-text-secondary)">{report}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-theme ref="theme" appearance="system">
      <web-ui-button @click="inspect">读取并尝试改写</web-ui-button>
    </web-ui-theme>
    <output class="text-sm text-(--wui-color-text-secondary)">{{ report }}</output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiTheme } from '@greypan/web-ui'
import { useTemplateRef, ref } from 'vue'

const theme = useTemplateRef<WebUiTheme>('theme')
const report = ref('还没读取')

function inspect() {
  const el = theme.value
  if (!el) return
  const derived = el.resolvedAppearance
  const tampered = derived === 'dark' ? 'light' : 'dark'
  el.setAttribute('resolved-appearance', tampered)
  report.value = `解析结果 ${derived}；外部写入 ${tampered} 之后回读到 ${el.getAttribute('resolved-appearance')}`
}
</script>
```

### 嵌套作用域

层层嵌套多个 `<web-ui-theme>`，每一层独立解析各自的 `appearance` 与 `motion`。

```tsx
import type { ThemeAppearance } from '@greypan/web-ui'
import { useState } from 'react'

const appearances: { label: string; value: ThemeAppearance }[] = [
  { label: '浅色模式', value: 'light' },
  { label: '深色模式', value: 'dark' },
  { label: '跟随系统', value: 'system' }
]

export default function Demo() {
  const [outer, setOuter] = useState<ThemeAppearance>('light')
  const [middle, setMiddle] = useState<ThemeAppearance>('dark')
  const [inner, setInner] = useState<ThemeAppearance>('system')

  return (
    <web-ui-theme appearance={outer} motion="reduced">
      <div className="rounded-2xl border border-(--wui-color-border) bg-(--wui-color-page) p-4 text-(--wui-color-text)">
        <div className="flex flex-col items-start gap-2">
          <span className="text-xs text-(--wui-color-text-secondary)">第 1 层 · reduced 动效</span>
          <web-ui-segmented
            value={outer}
            aria-label="第 1 层外观"
            onInput={event => {
              const next = appearances.find(item => item.value === event.currentTarget.value)
              if (next) setOuter(next.value)
            }}
          >
            {appearances.map(item => (
              <web-ui-segmented-trigger key={item.value} value={item.value}>
                {item.label}
              </web-ui-segmented-trigger>
            ))}
          </web-ui-segmented>
        </div>

        <web-ui-theme appearance={middle} motion="full">
          <div className="mt-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-page) p-4 text-(--wui-color-text)">
            <div className="flex flex-col items-start gap-2">
              <span className="text-xs text-(--wui-color-text-secondary)">第 2 层 · full 动效</span>
              <web-ui-segmented
                value={middle}
                aria-label="第 2 层外观"
                onInput={event => {
                  const next = appearances.find(item => item.value === event.currentTarget.value)
                  if (next) setMiddle(next.value)
                }}
              >
                {appearances.map(item => (
                  <web-ui-segmented-trigger key={item.value} value={item.value}>
                    {item.label}
                  </web-ui-segmented-trigger>
                ))}
              </web-ui-segmented>
            </div>

            <web-ui-theme appearance={inner}>
              <div className="mt-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-page) p-4 text-(--wui-color-text)">
                <div className="flex flex-col items-start gap-2">
                  <span className="text-xs text-(--wui-color-text-secondary)">第 3 层 · system 动效</span>
                  <web-ui-segmented
                    value={inner}
                    aria-label="第 3 层外观"
                    onInput={event => {
                      const next = appearances.find(item => item.value === event.currentTarget.value)
                      if (next) setInner(next.value)
                    }}
                  >
                    {appearances.map(item => (
                      <web-ui-segmented-trigger key={item.value} value={item.value}>
                        {item.label}
                      </web-ui-segmented-trigger>
                    ))}
                  </web-ui-segmented>
                </div>
              </div>
            </web-ui-theme>
          </div>
        </web-ui-theme>
      </div>
    </web-ui-theme>
  )
}
```

```vue
<template>
  <web-ui-theme :appearance="outer" motion="reduced">
    <div class="rounded-2xl border border-(--wui-color-border) bg-(--wui-color-page) p-4 text-(--wui-color-text)">
      <div class="flex flex-col items-start gap-2">
        <span class="text-xs text-(--wui-color-text-secondary)">第 1 层 · reduced 动效</span>
        <web-ui-segmented :value="outer" aria-label="第 1 层外观" @input="outer = pick($event.currentTarget.value)">
          <web-ui-segmented-trigger v-for="item in appearances" :key="item.value" :value="item.value">
            {{ item.label }}
          </web-ui-segmented-trigger>
        </web-ui-segmented>
      </div>

      <web-ui-theme :appearance="middle" motion="full">
        <div
          class="mt-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-page) p-4 text-(--wui-color-text)"
        >
          <div class="flex flex-col items-start gap-2">
            <span class="text-xs text-(--wui-color-text-secondary)">第 2 层 · full 动效</span>
            <web-ui-segmented
              :value="middle"
              aria-label="第 2 层外观"
              @input="middle = pick($event.currentTarget.value)"
            >
              <web-ui-segmented-trigger v-for="item in appearances" :key="item.value" :value="item.value">
                {{ item.label }}
              </web-ui-segmented-trigger>
            </web-ui-segmented>
          </div>

          <web-ui-theme :appearance="inner">
            <div
              class="mt-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-page) p-4 text-(--wui-color-text)"
            >
              <div class="flex flex-col items-start gap-2">
                <span class="text-xs text-(--wui-color-text-secondary)">第 3 层 · system 动效</span>
                <web-ui-segmented
                  :value="inner"
                  aria-label="第 3 层外观"
                  @input="inner = pick($event.currentTarget.value)"
                >
                  <web-ui-segmented-trigger v-for="item in appearances" :key="item.value" :value="item.value">
                    {{ item.label }}
                  </web-ui-segmented-trigger>
                </web-ui-segmented>
              </div>
            </div>
          </web-ui-theme>
        </div>
      </web-ui-theme>
    </div>
  </web-ui-theme>
</template>

<script setup lang="ts">
import type { ThemeAppearance } from '@greypan/web-ui'
import { ref } from 'vue'

const appearances: { label: string; value: ThemeAppearance }[] = [
  { label: '浅色模式', value: 'light' },
  { label: '深色模式', value: 'dark' },
  { label: '跟随系统', value: 'system' }
]

const outer = ref<ThemeAppearance>('light')
const middle = ref<ThemeAppearance>('dark')
const inner = ref<ThemeAppearance>('system')

function pick(value: string): ThemeAppearance {
  return appearances.find(item => item.value === value)?.value ?? 'light'
}
</script>
```

### 动效预设

通过 `motion`（`full`、`reduced`、`system`）控制作用域内的动效策略，并用 `isReducedMotion()` 查询结果。

```tsx
import type { ThemeMotion, WebUiTheme } from '@greypan/web-ui'
import { useRef, useState } from 'react'

const motions: { label: string; value: ThemeMotion }[] = [
  { label: 'full', value: 'full' },
  { label: 'reduced', value: 'reduced' },
  { label: 'system', value: 'system' }
]

export default function Demo() {
  const theme = useRef<WebUiTheme>(null)
  const [motion, setMotion] = useState<ThemeMotion>('system')
  const [reduced, setReduced] = useState('')

  return (
    <web-ui-theme ref={theme} appearance="light" motion={motion}>
      <div className="w-full max-w-md rounded-2xl bg-(--wui-color-page) p-4 text-(--wui-color-text)">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-sm text-(--wui-color-text-secondary)">motion</span>
          <web-ui-segmented
            value={motion}
            aria-label="示例作用域的动效模式"
            onInput={event => {
              const next = motions.find(item => item.value === event.currentTarget.value)
              if (next) setMotion(next.value)
            }}
          >
            {motions.map(item => (
              <web-ui-segmented-trigger key={item.value} value={item.value}>
                {item.label}
              </web-ui-segmented-trigger>
            ))}
          </web-ui-segmented>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <web-ui-select portal placeholder="打开看时长" aria-label="用于对比动效时长的 select">
            <web-ui-option value="enter" label="进场">
              进场
            </web-ui-option>
            <web-ui-option value="exit" label="退场">
              退场
            </web-ui-option>
          </web-ui-select>
          <web-ui-button
            variant="secondary"
            onClick={() => setReduced(`isReducedMotion() = ${String(theme.current?.isReducedMotion())}`)}
          >
            读取判定
          </web-ui-button>
          <output className="text-sm text-(--wui-color-text-secondary)">{reduced === '' ? '还没读取' : reduced}</output>
        </div>
      </div>
    </web-ui-theme>
  )
}
```

```vue
<template>
  <web-ui-theme ref="theme" appearance="light" :motion="motion">
    <div class="w-full max-w-md rounded-2xl bg-(--wui-color-page) p-4 text-(--wui-color-text)">
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <span class="text-sm text-(--wui-color-text-secondary)">motion</span>
        <web-ui-segmented :value="motion" aria-label="示例作用域的动效模式" @input="pick($event.currentTarget.value)">
          <web-ui-segmented-trigger v-for="item in motions" :key="item.value" :value="item.value">
            {{ item.label }}
          </web-ui-segmented-trigger>
        </web-ui-segmented>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <web-ui-select portal placeholder="打开看时长" aria-label="用于对比动效时长的 select">
          <web-ui-option value="enter" label="进场">进场</web-ui-option>
          <web-ui-option value="exit" label="退场">退场</web-ui-option>
        </web-ui-select>
        <web-ui-button variant="secondary" @click="inspect">读取判定</web-ui-button>
        <output class="text-sm text-(--wui-color-text-secondary)">{{ reduced === '' ? '还没读取' : reduced }}</output>
      </div>
    </div>
  </web-ui-theme>
</template>

<script setup lang="ts">
import type { ThemeMotion, WebUiTheme } from '@greypan/web-ui'
import { useTemplateRef, ref } from 'vue'

const motions: { label: string; value: ThemeMotion }[] = [
  { label: 'full', value: 'full' },
  { label: 'reduced', value: 'reduced' },
  { label: 'system', value: 'system' }
]

const theme = useTemplateRef<WebUiTheme>('theme')
const motion = ref<ThemeMotion>('system')
const reduced = ref('')

function pick(value: string) {
  const next = motions.find(item => item.value === value)
  if (next) motion.value = next.value
}

function inspect() {
  const el = theme.value
  if (!el) return
  reduced.value = `isReducedMotion() = ${String(el.isReducedMotion())}`
}
</script>
```

### Overlay root 与 portal

演示 portal 组件、`toast()` 与 `<web-ui-dialog>` 如何挂载到对应主题的 overlay 容器并继承该层 token。

```tsx
import { toast, type WebUiButton, type WebUiTheme } from '@greypan/web-ui'
import { useRef, useState } from 'react'

export default function Demo() {
  const theme = useRef<WebUiTheme>(null)
  const toastTarget = useRef<WebUiButton>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [report, setReport] = useState('还没读取')

  return (
    <web-ui-theme ref={theme} appearance="dark">
      <div className="w-full max-w-md rounded-2xl bg-(--wui-color-page) p-4 text-(--wui-color-text)">
        <div className="flex flex-wrap items-center gap-2">
          <web-ui-select portal placeholder="Portal select" aria-label="挂进作用域 overlay 容器的 select">
            <web-ui-option value="portal" label="Portal overlay">
              Portal overlay
            </web-ui-option>
            <web-ui-option value="token" label="Theme token">
              Theme token
            </web-ui-option>
          </web-ui-select>
          <web-ui-button
            ref={toastTarget}
            variant="secondary"
            onClick={() =>
              toast.info('作用域 toast', {
                message: '这条 toast 挂进示例自己的 overlay 容器。',
                duration: 3000,
                target: toastTarget.current ?? undefined
              })
            }
          >
            显示 toast
          </web-ui-button>
          <web-ui-button variant="secondary" onClick={() => setDialogOpen(true)}>
            打开对话框
          </web-ui-button>
          <web-ui-button
            variant="ghost"
            onClick={() =>
              setReport(
                theme.current?.getOverlayRoot() ? 'getOverlayRoot() 返回元素' : 'getOverlayRoot() 返回 undefined'
              )
            }
          >
            读取 overlay 容器
          </web-ui-button>
        </div>
        <output className="mt-2 block text-sm text-(--wui-color-text-secondary)">{report}</output>

        <web-ui-dialog
          open={dialogOpen}
          heading="作用域对话框"
          onopen-change={event => setDialogOpen(event.detail.open)}
        >
          对话框在原生 top layer，颜色与动效 token 仍从这一层继承。
          <web-ui-button slot="footer" variant="primary" full onClick={() => setDialogOpen(false)}>
            关闭
          </web-ui-button>
        </web-ui-dialog>
      </div>
    </web-ui-theme>
  )
}
```

```vue
<template>
  <web-ui-theme ref="theme" appearance="dark">
    <div class="w-full max-w-md rounded-2xl bg-(--wui-color-page) p-4 text-(--wui-color-text)">
      <div class="flex flex-wrap items-center gap-2">
        <web-ui-select portal placeholder="Portal select" aria-label="挂进作用域 overlay 容器的 select">
          <web-ui-option value="portal" label="Portal overlay">Portal overlay</web-ui-option>
          <web-ui-option value="token" label="Theme token">Theme token</web-ui-option>
        </web-ui-select>
        <web-ui-button ref="toast-target" variant="secondary" @click="showToast">显示 toast</web-ui-button>
        <web-ui-button variant="secondary" @click="dialogOpen = true">打开对话框</web-ui-button>
        <web-ui-button variant="ghost" @click="inspect">读取 overlay 容器</web-ui-button>
      </div>
      <output class="mt-2 block text-sm text-(--wui-color-text-secondary)">{{ report }}</output>

      <web-ui-dialog :open="dialogOpen" heading="作用域对话框" @open-change="dialogOpen = $event.detail.open">
        对话框在原生 top layer，颜色与动效 token 仍从这一层继承。
        <web-ui-button slot="footer" variant="primary" full @click="dialogOpen = false">关闭</web-ui-button>
      </web-ui-dialog>
    </div>
  </web-ui-theme>
</template>

<script setup lang="ts">
import { toast, type WebUiButton, type WebUiTheme } from '@greypan/web-ui'
import { useTemplateRef, ref } from 'vue'

const theme = useTemplateRef<WebUiTheme>('theme')
const toastTarget = useTemplateRef<WebUiButton>('toast-target')
const dialogOpen = ref(false)
const report = ref('还没读取')

function showToast() {
  toast.info('作用域 toast', {
    message: '这条 toast 挂进示例自己的 overlay 容器。',
    duration: 3000,
    target: toastTarget.value ?? undefined
  })
}

function inspect() {
  report.value = theme.value?.getOverlayRoot() ? 'getOverlayRoot() 返回元素' : 'getOverlayRoot() 返回 undefined'
}
</script>
```

### 在作用域内覆盖 token

在 `<web-ui-theme>` 作用域内的子元素上覆盖 `--wui-*` 尺寸与间距 token。

```tsx
export default function Demo() {
  return (
    <web-ui-theme appearance="light">
      <div className="flex flex-wrap gap-4 rounded-2xl bg-(--wui-color-page) p-4 text-(--wui-color-text)">
        <div className="flex flex-col items-start gap-[var(--wui-space-4)]">
          <p className="m-0 text-sm text-(--wui-color-text-secondary)">作用域默认值</p>
          <web-ui-button variant="primary">确定</web-ui-button>
          <web-ui-input value="宽度与高度都取默认档" aria-label="作用域默认值输入框"></web-ui-input>
        </div>

        <div className="flex flex-col items-start gap-[var(--wui-space-4)] [--wui-control-size:44px] [--wui-input-width:240px] [--wui-space-4:24px] [--wui-color-accent:#0f7b6c]">
          <p className="m-0 text-sm text-(--wui-color-text-secondary)">同一作用域内抬高一档</p>
          <web-ui-button variant="primary">确定</web-ui-button>
          <web-ui-input value="抬高了控件高度与宽度" aria-label="抬高尺寸输入框"></web-ui-input>
        </div>
      </div>
    </web-ui-theme>
  )
}
```

```vue
<template>
  <web-ui-theme appearance="light">
    <div class="flex flex-wrap gap-4 rounded-2xl bg-(--wui-color-page) p-4 text-(--wui-color-text)">
      <div class="flex flex-col items-start gap-[var(--wui-space-4)]">
        <p class="m-0 text-sm text-(--wui-color-text-secondary)">作用域默认值</p>
        <web-ui-button variant="primary">确定</web-ui-button>
        <web-ui-input value="宽度与高度都取默认档" aria-label="作用域默认值输入框"></web-ui-input>
      </div>

      <div
        class="flex flex-col items-start gap-[var(--wui-space-4)] [--wui-control-size:44px] [--wui-input-width:240px] [--wui-space-4:24px] [--wui-color-accent:#0f7b6c]"
      >
        <p class="m-0 text-sm text-(--wui-color-text-secondary)">同一作用域内抬高一档</p>
        <web-ui-button variant="primary">确定</web-ui-button>
        <web-ui-input value="抬高了控件高度与宽度" aria-label="抬高尺寸输入框"></web-ui-input>
      </div>
    </div>
  </web-ui-theme>
</template>
```

## API

### 属性

| 名称                  | 说明                                                                                  | 类型                           | 默认值     |
| --------------------- | ------------------------------------------------------------------------------------- | ------------------------------ | ---------- |
| `appearance`          | 配色方案：`light`、`dark` 或 `system`。                                               | `ThemeAppearance \| undefined` | -          |
| `resolved-appearance` | 解析后的配色方案，只读反射输出。                                                      | `ResolvedThemeAppearance`      | `'light'`  |
| `motion`              | 当前嵌套主题范围的动效偏好：`full`、`reduced` 或 `system`。                           | `ThemeMotion`                  | `'system'` |
| `no-reveal`           | 压制本层外观切换的揭示动画：存在即生效，appearance 照常提交但不启动 View Transition。 | `Boolean`                      | `false`    |

### Slot

| 名称      | 说明                 |
| --------- | -------------------- |
| `default` | 主题作用域内的内容。 |

### 方法

| 名称                | 说明                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `getOverlayRoot()`  | 返回该主题的 overlay 容器；未设置 `appearance` 时返回 `undefined`。                                               |
| `isReducedMotion()` | 当前主题范围是否应减少动效：`motion` 为 `reduced` / `full` 时直接给出 `true` / `false`，`system` 时跟随系统偏好。 |

### Portal 挂载规则

每个启用的 `<web-ui-theme>` 同时是默认的作用域 overlay 容器。

Portal 类组件在未显式传入 `overlayContainer` 时，会解析到最近的启用主题的 `getOverlayRoot()`。不带 `target` 的调用优先使用根主题的 overlay 容器。

没有启用的主题提供 overlay 容器时，回退到全局默认 overlay 容器。

### 行为说明

在其子树中定义基础、颜色、层级、阴影和动效 token。`motion="system"` 跟随 `prefers-reduced-motion`。使用 `motion="reduced"` 降低当前作用域的动效，或在嵌套主题中使用 `motion="full"` 恢复默认 token。

`system` 配色模式跟随 `prefers-color-scheme`。

`resolved-appearance` 是只读的派生宿主属性（同时以 `resolvedAppearance` property 暴露）。它的值始终是 `light` 或 `dark`。显式的 `appearance` 直接透传，`appearance="system"` 从 `prefers-color-scheme` 解析，并在系统深浅切换时实时更新。

未设置 `appearance` 的主题仍是未启用状态，但解析输出使用默认值 `light`。

这个 attribute 只由组件写入，外部改动会被恢复。因此调用方可以直接把选择器或 Tailwind 自定义变体绑定到 `resolved-appearance`，不必再维护第二份主题状态。

配色变化是否播放揭示动画，由当前主题范围的 `motion` 模式决定：`full` 始终播放，`reduced` 直接切换，`system` 跟随 `prefers-reduced-motion`。

根主题揭示整页。嵌套主题只揭示自己的区域。揭示方向跟随解析后的外观，深色与浅色两个方向反向播放。

以下情况都会立即应用新的 appearance，不播放揭示：浏览器不支持、作用域为 reduced-motion、时长为 0、上一次揭示尚未结束。`appearance="system"` 下的系统深浅切换不播放动画。

`no-reveal` attribute 存在时同样跳过揭示：appearance 照常提交、不启动 View Transition。它面向宿主的启动期首次外观应用这类「非用户发起」的变更，手动切换不应设置它。该 attribute 以「存在即生效」表达——动态绑定时必须以存在/移除切换（Vue 下 `:no-reveal="cond ? '' : null"`），绑定 `false` 会被序列化成 `no-reveal="false"` 而恒真，导致揭示动画静默永久失效。

根主题揭示期间会暂时阻止当前文档的新指针、键盘激活和可取消的输入事件；嵌套主题优先限制自身范围，无法归属的文档级事件按整个文档处理。滚轮会结束揭示以恢复滚动。程序化赋值、浏览器快捷键和部分输入法操作不受此保护。

主题宿主不绘制任何背景。组件库不在宿主页面上画背景，嵌入方对主题子树背后的表面保留完全控制权。

### 动效属性（motion）

用 `motion` 表达意图。默认 `motion="system"`：系统未要求减少动态效果时播放揭示，系统要求减少动态效果时不播放。`motion="full"` 始终播放。`motion="reduced"` 直接切换，不播放任何动画。

### 根节点 page 色同步

最外层的启用主题会把当前 `--wui-color-page` 同步到 `document.documentElement`，让页面画布跟随主题，包括橡皮筋回弹露出的区域。嵌套主题保留自己的作用域，不改写 root 值。

非实时：组件不观察宿主自身的样式变化，所以运行中修改宿主上的 `--wui-color-page`（行内样式、class 或媒体查询）不会立即同步，要等下一次 theme 连接或 `appearance` 变化。

页面色需要独立于主题 appearance 变化时，在 `:root` 或 `body` 上用 `!important` 定义自己的 `--wui-color-page`；或者让页面色跟随 `appearance` 变化。

### 基础 token

| 名称                       | 说明                             | 默认值  |
| -------------------------- | -------------------------------- | ------- |
| `--wui-input-width`        | 紧凑表单控件默认宽度             | `200px` |
| `--wui-input-number-width` | `<web-ui-input-number>` 默认宽度 | `160px` |
| `--wui-control-size`       | 控件默认高度和方形最小宽         | `36px`  |
| `--wui-overlay-min-width`  | 锚定 overlay 最小宽度            | `200px` |
| `--wui-focus-ring-width`   | focus indicator 宽度             | `3px`   |

### 排版 token

字号按文字承担的角色命名，而不是按它在尺度中的位置。`caption` 是密集界面上的小标签，`readout` 用于展示数字，无后缀的基准字号是正文，`title` 是有界卡片标题。字重按粗细命名，行高按这段文字需要的垂直留白命名。

这一族与外观无关，浅色和深色下取值相同。

组件里的 `line-height: 1` 和 `line-height: 0` 不是排版意义上的行高，也没有对应的 token。

### 排版 token 列表

| 名称                         | 说明                                                | 默认值 |
| ---------------------------- | --------------------------------------------------- | ------ |
| `--wui-font-size-caption`    | 密集界面小标签（badge、toast 时间戳、菜单分组标题） | `12px` |
| `--wui-font-size-readout`    | 数字显示（图片预览的计数与缩放比例）                | `13px` |
| `--wui-font-size`            | 正文与控件的基础字号（含控件的占位文本）            | `14px` |
| `--wui-font-size-title`      | 有界卡片标题（dialog、抽屉）                        | `18px` |
| `--wui-font-weight-medium`   | 强调行内文字的中等字重                              | `500`  |
| `--wui-font-weight-semibold` | 标题的半粗字重                                      | `600`  |
| `--wui-line-height-tight`    | 大号标题的紧行高                                    | `1.2`  |
| `--wui-line-height-snug`     | 中号标题的适中行高                                  | `1.4`  |
| `--wui-line-height-normal`   | 正文的常规行高                                      | `1.5`  |
| `--wui-line-height-relaxed`  | 长文阅读的宽松行高                                  | `1.6`  |

### 间距 token

以 4px 为基准的六级间距，止于 24px。它不替代组件各自的覆盖 token（`--wui-button-px`、`--wui-dialog-padding` 等），而是作为这些 token 的回退默认值。覆盖某一级，就会在所有使用这一级的调用点上调整密度。

这一级刻意不含 `1px`、`2px`、`6px`、`7.5px`、`10px` 和负值。它们分别是发丝线与描边、光学修正、半级耦合值和负外边距抵消，不构成共享的间距语义。

对齐视口或宿主内容边缘的偏移量不属于这一级，即使正好是 4px 的倍数：

- `--wui-image-preview-edge-gap`
- `--wui-toast-viewport-gap`
- `--wui-layout-mobile-toggle-left`
- `--wui-back-top-right` / `--wui-back-top-left` / `--wui-back-top-bottom`
- `--wui-drawer-inset`
- `--wui-drawer-close-right`

它们的参照是屏幕或宿主的内容边缘，而不是相邻元素之间的间距。`--wui-drawer-close-top` 是例外：它跟随抽屉的头部内边距。

由组件的 `size` prop 派生的间距也不属于这一级（例如 `<web-ui-empty>` 的内边距与图形尺寸随 `--wui-empty-size` 缩放）。这类值跟随 `size`，直接写 px。

覆盖必须写在 `<web-ui-theme>` 作用域内。

没有主题作用域的 overlay 无法读取间距级，会回退到字面量默认值。

### 间距 token

| 名称            | 说明                       | 默认值 |
| --------------- | -------------------------- | ------ |
| `--wui-space-1` | 紧凑内边距（badge、菜单）  | `4px`  |
| `--wui-space-2` | 控件间距、组间距、行内间距 | `8px`  |
| `--wui-space-3` | 控件水平内边距             | `12px` |
| `--wui-space-4` | 标准区块间距               | `16px` |
| `--wui-space-5` | overlay 内容内边距         | `20px` |
| `--wui-space-6` | 宽 overlay 内边距          | `24px` |

### 选择控件 token

| 名称                                  | 说明                                   | 默认值               |
| ------------------------------------- | -------------------------------------- | -------------------- |
| `--wui-selection-control-size`        | indicator（圆点 / 方框）宽高           | `18px`               |
| `--wui-selection-control-gap`         | indicator 与 label 之间的间距          | `var(--wui-space-2)` |
| `--wui-radio-group-vertical-gap`      | `<web-ui-radio-group>` 纵向成员间距    | `var(--wui-space-2)` |
| `--wui-radio-group-horizontal-gap`    | `<web-ui-radio-group>` 横向成员间距    | `var(--wui-space-4)` |
| `--wui-checkbox-group-vertical-gap`   | `<web-ui-checkbox-group>` 纵向成员间距 | `var(--wui-space-2)` |
| `--wui-checkbox-group-horizontal-gap` | `<web-ui-checkbox-group>` 横向成员间距 | `var(--wui-space-4)` |

### 圆角 token

| 名称                   | 说明                                            | 默认值                 |
| ---------------------- | ----------------------------------------------- | ---------------------- |
| `--wui-radius-control` | 小型控件的胶囊圆角（按钮、输入框、开关、选项…） | `calc(infinity * 1px)` |
| `--wui-radius-menu`    | 菜单 / popover 浮动面板与 toast                 | `22px`                 |
| `--wui-radius-overlay` | 大型覆盖层：dialog、抽屉、布局侧边栏            | `28px`                 |

### 层级 token

| 名称                         | 说明            | 默认值 |
| ---------------------------- | --------------- | ------ |
| `--wui-layer-inline-overlay` | 组件内 overlay  | `10`   |
| `--wui-layer-header`         | 页面头部        | `100`  |
| `--wui-layer-auxiliary`      | 悬浮工具控件    | `200`  |
| `--wui-layer-banner`         | 横幅            | `300`  |
| `--wui-layer-tabbar`         | 标签栏          | `400`  |
| `--wui-layer-sidebar`        | 侧边栏          | `500`  |
| `--wui-layer-menu`           | 菜单 / 浮动面板 | `1000` |
| `--wui-layer-menu-nested`    | 嵌套菜单        | `1100` |
| `--wui-layer-toast`          | Toast           | `2000` |
| `--wui-layer-loading`        | 加载提示        | `3000` |

### 动效 token

duration 默认值：

- `--wui-duration-press: 80ms`
- `--wui-duration-feedback: 100ms`
- `--wui-duration-trigger: 160ms`
- `--wui-duration-focus: 200ms`
- `--wui-duration-float-enter: 240ms`
- `--wui-duration-float-exit: 160ms`
- `--wui-duration-dialog-enter: 320ms`
- `--wui-duration-dialog-exit: 260ms`
- `--wui-duration-drawer-enter: 280ms`
- `--wui-duration-drawer-exit: 240ms`
- `--wui-duration-drawer-nested: 450ms`
- `--wui-duration-toast-enter: 280ms`
- `--wui-duration-toast-exit: 200ms`
- `--wui-duration-collapse-enter: 200ms`
- `--wui-duration-collapse-exit: 160ms`
- `--wui-duration-layout: 200ms`
- `--wui-duration-swipe-settle: 220ms`（image-preview 轮播回位）
- `--wui-duration-spin: 600ms`（图标旋转）
- `--wui-duration-spinner: 800ms`（spinner 叶片追光）
- `--wui-theme-transition-duration: 500ms`（主题配色揭示）

缓动 token：

- `--wui-ease-enter`
- `--wui-ease-dialog`（`cubic-bezier(0.2, 0, 0, 1)`）
- `--wui-ease-slide`
- `--wui-ease-float`（`cubic-bezier(0.4, 0.38, 0.2, 1)`，锚定浮动面板专用的无回弹弹簧拟合曲线）
- `--wui-ease-swipe`（`cubic-bezier(0.32, 0.72, 0, 1)`，轮播回位的减速收尾）
- `--wui-theme-transition-easing: ease-in`

进入缩放是 `--wui-scale-enter: 0.9`，浮动面板与 image-preview 的图片舞台层由小到大展开。dialog 使用 `--wui-dialog-scale-enter: 1.1`，从大到小收缩入场，退场反向播放。

`motion="reduced"` 下所有转场时长归零，轮播回位也一并归零。两个无限加载循环只放慢，不会停（`--wui-duration-spin` / `--wui-duration-spinner`：`600ms` / `800ms` → `1600ms`）。加载指示冻结会让人以为界面卡死。

悬停与激活的背景反馈即时切换，没有过渡动画。选中态、按压与焦点使用带时长的过渡，在减少动态效果时同样归零。

### 颜色 token

| 名称                                   | 说明                                                                        | 浅色默认值                                                              | 深色默认值                                                                            |
| -------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `--wui-color-page`                     | 页面背景                                                                    | `#fff`                                                                  | `#111113`                                                                             |
| `--wui-color-surface`                  | 普通表面                                                                    | `#fff`                                                                  | `#2c2c2e`                                                                             |
| `--wui-color-surface-raised`           | 抬升表面                                                                    | `#f2f2f7`                                                               | `#303034`                                                                             |
| `--wui-color-surface-control`          | 中性可交互控件表面                                                          | `#eeeef3`                                                               | `#3a3a3e`                                                                             |
| `--wui-color-surface-control-shade`    | 中性控件交互态混色基准                                                      | `#1b1b30`                                                               | `#000`                                                                                |
| `--wui-color-surface-secondary`        | Secondary 变体控件表面                                                      | `#ebebf2`                                                               | `#28282c`                                                                             |
| `--wui-color-surface-secondary-hover`  | Secondary 变体控件悬停背景                                                  | `color-mix(... text 4%, surface-secondary)`                             | `color-mix(... text 6%, surface-secondary)`                                           |
| `--wui-color-surface-secondary-active` | Secondary 变体控件按下背景                                                  | `color-mix(... text 10%, surface-secondary)`                            | `color-mix(... text 15%, surface-secondary)`                                          |
| `--wui-color-surface-track`            | Slider/Switch 轨道表面                                                      | `#eeeef3`                                                               | `#444448`                                                                             |
| `--wui-color-surface-menu`             | 菜单和浮动面板表面                                                          | `rgb(250 250 253 / 0.76)`                                               | `rgb(48 48 52 / 0.82)`                                                                |
| `--wui-color-surface-glass`            | 液态玻璃表面                                                                | `rgb(250 250 253 / 0.34)`                                               | `rgb(36 36 40 / 0.56)`                                                                |
| `--wui-color-surface-glass-hover`      | 玻璃完整悬停背景                                                            | `color-mix(... text 4%, surface-glass)`                                 | `color-mix(... text 6%, surface-glass)`                                               |
| `--wui-color-surface-glass-active`     | 玻璃完整按下背景                                                            | `color-mix(... text 10%, surface-glass)`                                | `color-mix(... text 15%, surface-glass)`                                              |
| `--wui-color-surface-overlay`          | 半透明覆盖层表面                                                            | `rgb(248 248 252 / 0.92)`                                               | `rgb(32 32 36 / 0.88)`                                                                |
| `--wui-color-surface-sidebar`          | 侧边栏面板表面                                                              | `rgb(247 248 252 / 0.82)`                                               | `rgb(26 26 29 / 0.84)`                                                                |
| `--wui-color-surface-segmented`        | Segmented `inset` 变体 indicator 表面（与控件同级）                         | `#eeeef3`                                                               | `#3a3a3e`                                                                             |
| `--wui-color-surface-segmented-track`  | Segmented `raised` 变体轨道表面                                             | `#eeeef3`                                                               | `#3a3a3e`                                                                             |
| `--wui-color-surface-selected`         | 选中面（`raised` 变体 indicator）                                           | `#fff`                                                                  | `#1c1c1f`                                                                             |
| `--wui-color-text`                     | 主要文本                                                                    | `#1b1b20`                                                               | `#dcdce0`                                                                             |
| `--wui-color-text-secondary`           | 次要文本                                                                    | `#6a6a70`                                                               | `#98989f`                                                                             |
| `--wui-color-text-tertiary`            | 三级文本和弱意图图标                                                        | `color-mix(in srgb, var(--wui-color-text) 35%, transparent)`            | `color-mix(in srgb, var(--wui-color-text) 42%, transparent)`                          |
| `--wui-color-text-disabled`            | 禁用态前景文本                                                              | `color-mix(in srgb, var(--wui-color-text) 32%, transparent)`            | `color-mix(in srgb, var(--wui-color-text) 38%, transparent)`                          |
| `--wui-color-text-placeholder`         | 输入类与选择器占位提示文本                                                  | `#828288`                                                               | `#84848c`                                                                             |
| `--wui-color-state-layer-hover`        | 透明悬停层                                                                  | `color-mix(in srgb, var(--wui-color-text) 4%, transparent)`             | `color-mix(in srgb, var(--wui-color-text) 6%, transparent)`                           |
| `--wui-color-state-layer-active`       | 透明按下层                                                                  | `color-mix(in srgb, var(--wui-color-text) 10%, transparent)`            | `color-mix(in srgb, var(--wui-color-text) 15%, transparent)`                          |
| `--wui-color-border`                   | 常规边框和分隔线                                                            | `rgb(0 0 0 / 0.1)`                                                      | `rgb(255 255 255 / 0.11)`                                                             |
| `--wui-color-glass-highlight`          | 表面 inset 高光                                                             | `rgb(255 255 255 / 0.9)`                                                | `rgb(255 255 255 / 0.22)`                                                             |
| `--wui-color-glass-ring`               | 1px 描边环底色                                                              | `rgb(0 0 0 / 0.05)`                                                     | `rgb(255 255 255 / 0.08)`                                                             |
| `--wui-color-glass-ring-sheen`         | 描边环角落受光光泽                                                          | `rgb(255 255 255 / 0.5)`                                                | `rgb(255 255 255 / 0.24)`                                                             |
| `--wui-color-glass-ring-shade`         | 描边环角落背光压暗                                                          | `rgb(0 0 0 / 0.03)`                                                     | `rgb(0 0 0 / 0.55)`                                                                   |
| `--wui-color-accent`                   | Accent 和输入焦点边框                                                       | `#0088fe`                                                               | `#0a84ff`                                                                             |
| `--wui-color-on-accent`                | Accent 上的前景色                                                           | `#fff`                                                                  | `#fff`                                                                                |
| `--wui-color-on-danger`                | `danger` 背景上的前景色                                                     | `#fff`                                                                  | `#000`                                                                                |
| `--wui-color-on-control`               | 控件内芯前景色                                                              | `#fff`                                                                  | `#f2f2f7`                                                                             |
| `--wui-color-success`                  | 成功                                                                        | `#16a34a`                                                               | `#30d158`                                                                             |
| `--wui-color-warning`                  | 警告                                                                        | `#d97706`                                                               | `#ff9f0a`                                                                             |
| `--wui-color-danger`                   | 危险                                                                        | `#dc2626`                                                               | `#ff453a`                                                                             |
| `--wui-color-danger-tint`              | tinted destructive（`danger` 按钮）的 label；它的 28% 压在 surface 上即衬底 | `#e63e3e`                                                               | `#ff453a`                                                                             |
| `--wui-color-info`                     | 信息                                                                        | `#2563eb`                                                               | `#64d2ff`                                                                             |
| `--wui-color-backdrop`                 | 模态遮罩                                                                    | `rgb(0 0 0 / 0.12)`                                                     | `rgb(0 0 0 / 0.52)`                                                                   |
| `--wui-color-focus-ring`               | focus indicator 颜色，由 accent 派生                                        | `color-mix(in srgb, var(--wui-color-accent, #0088fe) 55%, transparent)` | `color-mix(in srgb, var(--wui-color-accent, #0a84ff) 62%, var(--wui-color-text) 38%)` |
| `--wui-scrollbar-handle`               | 原生 scrollbar handle 颜色                                                  | `rgb(0 0 0 / 0.39)`                                                     | `rgb(255 255 255 / 0.5)`                                                              |

`--wui-scrollbar-handle` 在 `.wui-scroll` 容器内只作用于 fine pointer 环境；coarse pointer 设备上组件滚动容器回退平台原生 scrollbar 样式。宽度方面，Apple 平台（macOS / iOS）保持 `scrollbar-width: auto` 原生粗细，Windows / Linux 桌面端自动在根节点同步 `--wui-scrollbar-width: thin` 收窄经典滚动条（可由消费方显式覆写）。文档级用法（如 `html { scrollbar-color: var(--wui-scrollbar-handle) transparent }`）不受影响。

### 阴影 token

| 名称                   | 说明             | 浅色默认值                                                                                                                                   | 深色默认值                                                                                        |
| ---------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `--wui-shadow-overlay` | 模态 / 抽屉阴影  | `2px 16px 40px rgb(0 0 0 / 0.4)`                                                                                                             | `0 22px 52px rgb(0 0 0 / 0.6), 0 4px 14px rgb(0 0 0 / 0.34)`                                      |
| `--wui-shadow-panel`   | 小型浮动面板阴影 | `0 0 0 0.5px rgb(0 0 0 / 0.08), 0 4px 12px rgb(0 0 0 / 0.08), 0 12px 28px rgb(0 0 0 / 0.14)`                                                 | `0 0 0 0.5px rgb(255 255 255 / 0.08), 0 8px 20px rgb(0 0 0 / 0.4), 0 18px 40px rgb(0 0 0 / 0.54)` |
| `--wui-shadow-glass`   | 液态玻璃基础阴影 | `0 0.5px 1px rgb(0 0 0 / 0.009), 0 3px 6px -1px rgb(0 0 0 / 0.011), 0 5px 12px -2px rgb(0 0 0 / 0.009), 0 10px 24px -3px rgb(0 0 0 / 0.006)` | `0 8px 20px -4px rgb(0 0 0 / 0.26)`                                                               |

### 玻璃效果 token

`--wui-glass-brightness` 浅色模式为 `1.06`，深色模式为 `1.02`；`--wui-glass-shadow` 默认取 `--wui-shadow-glass`，可在单个 `.wui-glass` 元素上覆写外投影而不影响内高光与后代玻璃面。

`--wui-glass-corner-radius` 默认值为 `32px`。非胶囊玻璃表面会用自身的语义圆角覆盖它（menu / popover / tooltip / toast 取 `--wui-radius-menu`，`textarea` 取 `calc(var(--wui-control-size) / 2)` 且不受 `--wui-radius-menu` 影响，浮层取 `--wui-radius-overlay`，抽屉取 `--wui-drawer-radius`），这样对角描边的光影会跟随 token 覆盖一起变化。

胶囊控件是例外：光影渐变需要物理尺寸，所以继续使用由控件实际尺寸推导出的有限圆角值。

### 安全区 token

安全区 token 让锚定视口的组件（`drawer`、`image-preview`、`dialog`、`toast`、`back-top`、`context-menu`，以及 `select`、`multi-select`、`combobox`、`autocomplete` 的横向视口边界）在页面声明 `viewport-fit=cover` 时自动避让刘海、灵动岛与底部手势条。

| Token                    | 说明               | 默认值                             |
| ------------------------ | ------------------ | ---------------------------------- |
| `--wui-safe-area-top`    | 顶部视口安全区边距 | `env(safe-area-inset-top, 0px)`    |
| `--wui-safe-area-bottom` | 底部视口安全区边距 | `env(safe-area-inset-bottom, 0px)` |
| `--wui-safe-area-left`   | 左侧视口安全区边距 | `env(safe-area-inset-left, 0px)`   |
| `--wui-safe-area-right`  | 右侧视口安全区边距 | `env(safe-area-inset-right, 0px)`  |

这些 token 通过标准 CSS 自定义属性继承。如果宿主应用或祖先容器已经自行处理了安全区留白，可以在全局或单个组件宿主上覆写 `--wui-safe-area-*: 0px`（例如 `--wui-safe-area-bottom: 0px`）关闭对应方向的安全区叠加。

### 内部自定义属性（wui-internal）

以 `--wui-internal-*` 为前缀的变量不属于公共 token API，调用方不应覆盖。

其中少数按主题分档，让 handle 与 indicator 在浅色下用更轻的浮起强度，而不必在组件里写死：`--wui-internal-switch-thumb-shadow`、`--wui-internal-switch-thumb-shadow-pressed`、`--wui-internal-segmented-indicator-shadow`、`--wui-internal-segmented-indicator-shadow-pressed`。

## FAQ

### 为什么给 web-ui-theme 设置布局样式或背景色没有效果？

`<web-ui-theme>` 宿主不生成布局盒，也不绘制任何背景。请将边框、内边距、间距以及 `--wui-color-page`、`--wui-color-text` 等样式写在作用域内的子元素上。

### 应该在哪里覆盖 CSS token？为什么在子元素上改 --wui-color-accent 不会更新焦点环？

请在 `<web-ui-theme>` 作用域内的子元素上覆盖 token，以覆盖主题自身的声明。由于 `--wui-color-focus-ring` 在主题层由 `--wui-color-accent` 派生，仅在子元素上覆盖 `--wui-color-accent` 不会自动重算焦点环颜色，必要时请一并覆盖 `--wui-color-focus-ring`。

### motion 会向嵌套主题继承吗？动态绑定 no-reveal 有什么注意事项？

`motion` 按作用域独立设置，不会从祖先主题继承，省略时默认为 `system`。`no-reveal` 用于跳过启动期非用户触发外观变更时的 View Transition，且仅以属性是否存在判定：动态绑定时必须增删属性（如 Vue 中 `:no-reveal="cond ? '' : null"`），切勿直接绑定 `false`（会序列化为 `no-reveal="false"` 导致揭示动画永久关闭）。

### 如何监听解析后的浅色或深色外观？

读取 `resolvedAppearance` 或使用 CSS 选择器、`MutationObserver` 观察 `resolved-appearance` attribute。该值始终为 `'light'` 或 `'dark'`（未设置 `appearance` 时默认为 `'light'`），在 `appearance="system"` 下会随系统深浅实时更新，且外部改写会被组件自动恢复。

### 嵌套主题与页面根节点背景色同步如何工作？

只有最外层已启用的 `<web-ui-theme>` 会在连接或 `appearance` 变化时将 `--wui-color-page` 同步到 `document.documentElement`（不会实时监听宿主行内样式改动），嵌套主题不改写根节点。若页面背景需独立于主题变化，请在 `:root` 或 `body` 上用 `!important` 定义 `--wui-color-page`。
