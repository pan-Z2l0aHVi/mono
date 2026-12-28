# Button

[English](./button.md) | 简体中文

用于触发即时操作，例如提交表单、打开对话框或切换状态。

## 示例

### 变体

通过 `variant` 选择视觉层级，支持 `primary`、`secondary`、`ghost`、`danger` 和默认 `glass`。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button variant="primary">Primary</web-ui-button>
      <web-ui-button variant="secondary">Secondary</web-ui-button>
      <web-ui-button variant="ghost">Ghost</web-ui-button>
      <web-ui-button variant="danger">Danger</web-ui-button>
      <web-ui-button variant="glass">Glass</web-ui-button>
      <web-ui-button>没写 variant（同样是 glass）</web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button variant="primary">Primary</web-ui-button>
    <web-ui-button variant="secondary">Secondary</web-ui-button>
    <web-ui-button variant="ghost">Ghost</web-ui-button>
    <web-ui-button variant="danger">Danger</web-ui-button>
    <web-ui-button variant="glass">Glass</web-ui-button>
    <web-ui-button>没写 variant（同样是 glass）</web-ui-button>
  </div>
</template>
```

### 尺寸

使用 `size` 传入裸像素数字或 CSS 长度即可调整按钮高度（默认取 `--wui-control-size`，即 `36px`）。

```tsx
import { lucideSearch } from '@greypan/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button variant="primary" size="28">
        Small 28
      </web-ui-button>
      <web-ui-button variant="primary">默认 36</web-ui-button>
      <web-ui-button variant="primary" size="48">
        Large 48
      </web-ui-button>
      <web-ui-button icon size="48" aria-label="大号搜索">
        <web-ui-icon icon={lucideSearch} size={20}></web-ui-icon>
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button variant="primary" size="28">Small 28</web-ui-button>
    <web-ui-button variant="primary">默认 36</web-ui-button>
    <web-ui-button variant="primary" size="48">Large 48</web-ui-button>
    <web-ui-button icon size="48" aria-label="大号搜索">
      <web-ui-icon :icon="lucideSearch" :size="20"></web-ui-icon>
    </web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/icons'
</script>
```

### 宽度

设置 `full` 可占满父容器宽度，或通过 `--wui-button-width` 指定固定宽度（同时设置时 `full` 优先）。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-5">
      <web-ui-button full variant="primary">
        full：占满整行
      </web-ui-button>

      <div className="grid w-full grid-cols-2 gap-2">
        <web-ui-button full variant="primary">
          full：占满这一列
        </web-ui-button>
        <web-ui-button full>full：glass 档</web-ui-button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="secondary" className="[--wui-button-width:160px]">
          160px 宽
        </web-ui-button>
        <web-ui-button variant="secondary" size="40" className="[--wui-button-width:220px]">
          40×220
        </web-ui-button>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-5">
    <web-ui-button full variant="primary">full：占满整行</web-ui-button>

    <div class="grid w-full grid-cols-2 gap-2">
      <web-ui-button full variant="primary">full：占满这一列</web-ui-button>
      <web-ui-button full>full：glass 档</web-ui-button>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button variant="secondary" class="[--wui-button-width:160px]">160px 宽</web-ui-button>
      <web-ui-button variant="secondary" size="40" class="[--wui-button-width:220px]">40×220</web-ui-button>
    </div>
  </div>
</template>
```

### 前缀和后缀

通过 `prefix` 和 `suffix` 具名 slot 在标签两侧放置图标或辅助内容。

```tsx
import { lucideChevronLeft, lucideChevronRight, lucideSearch } from '@greypan/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-button variant="secondary">
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
        搜索
      </web-ui-button>
      <web-ui-button variant="secondary">
        下一页
        <web-ui-icon slot="suffix" icon={lucideChevronRight}></web-ui-icon>
      </web-ui-button>
      <web-ui-button variant="primary">
        <web-ui-icon slot="prefix" icon={lucideChevronLeft}></web-ui-icon>
        返回
        <span slot="suffix" className="opacity-60">
          Enter
        </span>
      </web-ui-button>
      <web-ui-button>
        <span slot="prefix">prefix</span>
        button
        <span slot="suffix">suffix</span>
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-button variant="secondary">
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
      搜索
    </web-ui-button>
    <web-ui-button variant="secondary">
      下一页
      <web-ui-icon slot="suffix" :icon="lucideChevronRight"></web-ui-icon>
    </web-ui-button>
    <web-ui-button variant="primary">
      <web-ui-icon slot="prefix" :icon="lucideChevronLeft"></web-ui-icon>
      返回
      <span slot="suffix" class="opacity-60">Enter</span>
    </web-ui-button>
    <web-ui-button>
      <span slot="prefix">prefix</span>
      button
      <span slot="suffix">suffix</span>
    </web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronLeft, lucideChevronRight, lucideSearch } from '@greypan/icons'
</script>
```

### 图标模式

设置 `icon` 将按钮渲染为正方形图标按钮，并在默认插槽中放入图标同时提供 `aria-label`。

```tsx
import { lucideSearch } from '@greypan/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button icon aria-label="搜索">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="primary" aria-label="搜索">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="secondary" aria-label="搜索">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="ghost" aria-label="搜索">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="danger" aria-label="搜索">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="primary" loading aria-label="加载中">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon aria-label="加号">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24">
          <path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z" />
        </svg>
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button icon aria-label="搜索">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="primary" aria-label="搜索">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="secondary" aria-label="搜索">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="ghost" aria-label="搜索">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="danger" aria-label="搜索">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="primary" loading aria-label="加载中">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon aria-label="加号">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24">
        <path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z" />
      </svg>
    </web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/icons'
</script>
```

### 禁用和加载

`disabled` 和 `loading` 都会阻断交互并移出 Tab 序，`loading` 还会展示加载中的 spinner。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [pending, setPending] = useState(false)

  return (
    <div className="flex flex-col items-start gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button disabled>Disabled</web-ui-button>
        <web-ui-button variant="primary" disabled>
          Disabled
        </web-ui-button>
        <web-ui-button loading>加载中</web-ui-button>
        <web-ui-button variant="primary" loading>
          加载中
        </web-ui-button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="primary" loading={pending} onClick={() => setPending(true)}>
          保存
        </web-ui-button>
        <web-ui-button variant="secondary" disabled={!pending} onClick={() => setPending(false)}>
          结束等待
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">
          loading：{pending ? 'true，保存按钮点不动' : 'false'}
        </output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-4">
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button disabled>Disabled</web-ui-button>
      <web-ui-button variant="primary" disabled>Disabled</web-ui-button>
      <web-ui-button loading>加载中</web-ui-button>
      <web-ui-button variant="primary" loading>加载中</web-ui-button>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button variant="primary" :loading="pending" @click="pending = true">保存</web-ui-button>
      <web-ui-button variant="secondary" :disabled="!pending" @click="pending = false">结束等待</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">
        loading：{{ pending ? 'true，保存按钮点不动' : 'false' }}
      </output>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const pending = ref(false)
</script>
```

### 点击和按压状态

直接在 `<web-ui-button>` 上监听原生 `click` 事件，指针点击、Enter 和 Space 都会触发同一事件。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [clicks, setClicks] = useState(0)

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button variant="primary" onClick={() => setClicks(count => count + 1)}>
        按一下
      </web-ui-button>
      <web-ui-button variant="primary" disabled onClick={() => setClicks(count => count + 1)}>
        禁用（点了不计数）
      </web-ui-button>
      <web-ui-button variant="primary" loading onClick={() => setClicks(count => count + 1)}>
        加载（点了不计数）
      </web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">click：{clicks} 次</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button variant="primary" @click="clicks += 1">按一下</web-ui-button>
    <web-ui-button variant="primary" disabled @click="clicks += 1">禁用（点了不计数）</web-ui-button>
    <web-ui-button variant="primary" loading @click="clicks += 1">加载（点了不计数）</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">click：{{ clicks }} 次</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const clicks = ref(0)
</script>
```

### 表单提交与重置

设置 `type="submit"` 或 `type="reset"` 可将原生提交与重置动作转发给外层 `<form>`。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [submitted, setSubmitted] = useState('')

  return (
    <form
      className="flex flex-wrap items-center gap-3"
      onSubmit={event => {
        event.preventDefault()
        const nickname = new FormData(event.currentTarget).get('nickname')
        const submitter = (event.nativeEvent as SubmitEvent).submitter
        setSubmitted(
          `nickname=${typeof nickname === 'string' && nickname !== '' ? nickname : '(空)'} · submitter=${
            submitter === null ? 'null' : '非 null'
          }`
        )
      }}
    >
      <web-ui-input name="nickname" placeholder="昵称"></web-ui-input>
      <web-ui-button type="submit" variant="primary">
        提交
      </web-ui-button>
      <web-ui-button
        type="submit"
        variant="secondary"
        onClick={event => {
          event.preventDefault()
          setSubmitted('这次 click 被 preventDefault，没有提交')
        }}
      >
        提交但被拦下
      </web-ui-button>
      <web-ui-button type="reset" variant="ghost" onClick={() => setSubmitted('')}>
        重置
      </web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">{submitted === '' ? '尚未提交' : submitted}</output>
    </form>
  )
}
```

```vue
<template>
  <form class="flex flex-wrap items-center gap-3" @submit="onSubmit">
    <web-ui-input name="nickname" placeholder="昵称"></web-ui-input>
    <web-ui-button type="submit" variant="primary">提交</web-ui-button>
    <web-ui-button type="submit" variant="secondary" @click="onCancelledClick">提交但被拦下</web-ui-button>
    <web-ui-button type="reset" variant="ghost" @click="submitted = ''">重置</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">{{ submitted === '' ? '尚未提交' : submitted }}</output>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const submitted = ref('')

function onSubmit(event: Event) {
  event.preventDefault()
  const nickname = new FormData(event.currentTarget as HTMLFormElement).get('nickname')
  const submitter = (event as SubmitEvent).submitter
  submitted.value = `nickname=${
    typeof nickname === 'string' && nickname !== '' ? nickname : '(空)'
  } · submitter=${submitter === null ? 'null' : '非 null'}`
}

function onCancelledClick(event: MouseEvent) {
  event.preventDefault()
  submitted.value = '这次 click 被 preventDefault，没有提交'
}
</script>
```

### CSS 变量

直接在 `<web-ui-button>` 宿主上覆盖间距和颜色变量，即可自定义内边距、插槽间距与各状态配色。

```tsx
import { lucideUpload } from '@greypan/icons'
import type { CSSProperties } from 'react'

const successOnly = {
  '--wui-button-color': '#09090b',
  '--wui-button-bg': 'var(--wui-color-success)'
} as CSSProperties

const fourStates = {
  '--wui-button-color': '#09090b',
  '--wui-button-bg': 'var(--wui-color-success)',
  '--wui-button-bg-hover': 'var(--wui-color-warning)',
  '--wui-button-bg-active': '#4ade80'
} as CSSProperties

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button variant="secondary" className="[--wui-button-px:28px] [--wui-button-gap:14px]">
        <web-ui-icon slot="prefix" icon={lucideUpload}></web-ui-icon>
        内边距与插槽间距都放宽
      </web-ui-button>
      <web-ui-button variant="primary" style={successOnly}>
        只换底色
      </web-ui-button>
      <web-ui-button variant="secondary" style={fourStates}>
        四档配色
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button class="[--wui-button-px:28px] [--wui-button-gap:14px]" variant="secondary">
      <web-ui-icon slot="prefix" :icon="lucideUpload"></web-ui-icon>
      内边距与插槽间距都放宽
    </web-ui-button>
    <web-ui-button :style="successOnly" variant="primary">只换底色</web-ui-button>
    <web-ui-button :style="fourStates" variant="secondary">四档配色</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideUpload } from '@greypan/icons'
import type { CSSProperties } from 'vue'

const successOnly = {
  '--wui-button-color': '#09090b',
  '--wui-button-bg': 'var(--wui-color-success)'
} as CSSProperties

const fourStates = {
  '--wui-button-color': '#09090b',
  '--wui-button-bg': 'var(--wui-color-success)',
  '--wui-button-bg-hover': 'var(--wui-color-warning)',
  '--wui-button-bg-active': '#4ade80'
} as CSSProperties
</script>
```

## API

### 属性

| 名称            | 说明                                                                                                               | 类型                                                         | 默认值     |
| --------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ | ---------- |
| `variant`       | 视觉变体；集合外的值回退到 `glass`。                                                                               | `'primary' \| 'secondary' \| 'ghost' \| 'danger' \| 'glass'` | `'glass'`  |
| `disabled`      | 禁用状态。                                                                                                         | `boolean`                                                    | `false`    |
| `loading`       | 加载态。同样阻断交互，并优先渲染 spinner。                                                                         | `boolean`                                                    | `false`    |
| `full`          | 占满父容器宽度。                                                                                                   | `boolean`                                                    | `false`    |
| `icon`          | 图标模式：宿主成正方形，默认插槽整体作为图标内容。                                                                 | `boolean`                                                    | `false`    |
| `size`          | 按钮高度；裸数字按 px 解释，也接受 CSS 长度（如 `32px`、`1.5rem`）。在 `<web-ui-button-group>` 内被组统一成 30px。 | `string`                                                     | `''`       |
| `type`          | 原生按钮的 `type`；非法值规范化成 `button`。                                                                       | `'button' \| 'submit' \| 'reset'`                            | `'button'` |
| `aria-label`    | 无障碍名称。                                                                                                       | `string \| null`                                             | `null`     |
| `aria-expanded` | 展开状态，供辅助技术读取。                                                                                         | `string \| null`                                             | `null`     |
| `aria-pressed`  | 切换按钮的按下状态，转发到内部原生按钮。                                                                           | `string \| null`                                             | `null`     |

### Slot

| 名称      | 说明                                                         |
| --------- | ------------------------------------------------------------ |
| `default` | 标签文字；`icon` 模式下整体作为图标内容。                    |
| `prefix`  | 标签左侧的图标或标识；`icon` 模式下不渲染。                  |
| `suffix`  | 标签右侧的图标或标识；空着的一侧不生成盒子，因此不占 `gap`。 |

### CSS 自定义属性

| 名称                     | 说明                                                                                                                                                                                                                                                    | 默认值               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `--wui-button-width`     | 按钮宽度；`full` 时被 `100%` 接管。                                                                                                                                                                                                                     | `max-content`        |
| `--wui-button-px`        | 水平内边距。                                                                                                                                                                                                                                            | `var(--wui-space-3)` |
| `--wui-button-gap`       | 前缀 / 标签 / 后缀三段之间的间距。                                                                                                                                                                                                                      | `var(--wui-space-2)` |
| `--wui-button-color`     | 按钮文字颜色，随变体变化。                                                                                                                                                                                                                              | 随变体               |
| `--wui-button-bg`        | 按钮背景颜色，随变体变化。                                                                                                                                                                                                                              | 随变体               |
| `--wui-button-bg-hover`  | 悬停背景颜色，只在 `(hover: hover) and (pointer: fine)` 生效；primary / secondary 由 `--wui-button-bg` 派生，danger 由 `--wui-button-color` 派生。                                                                                                      | 随变体               |
| `--wui-button-bg-active` | 按下态背景颜色，`:active` 且非禁用时生效（glass 变体同步切换至 active 亮度），不挑指针设备；`aria-expanded="true"` 仅表达展开语义，不改变静息背景、悬停或按压反馈。primary / secondary 由 `--wui-button-bg` 派生，danger 由 `--wui-button-color` 派生。 | 随变体               |
| `--wui-button-cursor`    | 按钮光标样式（例如导航类动作可设为 `pointer`）；禁用态仍由 `:disabled` 规则固定为 `not-allowed`。                                                                                                                                                       | `default`            |

## FAQ

### disabled、loading 与 aria-disabled 对交互有什么影响？

`disabled`、`loading` 以及外层 `<fieldset disabled>` 都会真正禁用内部原生按钮：阻断点击和表单动作，同时移出 Tab 序。`aria-disabled` 既不会被读取也不会被转发，手动写在宿主上不会阻止点击。

### icon 模式与 loading、prefix/suffix 及无障碍有什么关系？

`icon` 模式下宿主呈正方形（除非设置了 `full` 或 `--wui-button-width`），`prefix` 与 `suffix` 不会渲染，且需要提供 `aria-label` 以免读屏播报空按钮。同时开启 `loading` 时 spinner 会直接替换 `default` slot；非 `icon` 模式下，`loading` 会在标签前以 spinner 替代 `prefix`，标签与 `suffix` 保持显示。

### submit 和 reset 按钮在表单中如何工作？

`type="submit"` 与 `type="reset"` 会在当前 `click` 的所有同步监听器执行完毕后再转发给外层 `<form>`，因此在点击事件中调用 `event.preventDefault()` 可以取消提交或重置。`<web-ui-button>` 不会向 `FormData` 贡献值，且 `SubmitEvent.submitter` 始终为 `null`。

### 为什么祖先元素上继承的按钮颜色变量不生效？

各变体会直接在 `<web-ui-button>` 宿主上声明 `--wui-button-color`、`--wui-button-bg`、`--wui-button-bg-hover` 和 `--wui-button-bg-active`，因此祖先元素上的继承值无法覆盖它们，需要写在按钮宿主自身或行内 `style` 中。`primary` 与 `secondary` 的悬停/按下态会从 `--wui-button-bg` 自动派生，`danger` 的浅红衬底与状态色从 `--wui-color-danger-tint` 派生；`glass` 则不会自动派生，修改 `--wui-button-bg` 时需一并提供 `--wui-button-bg-hover` 和 `--wui-button-bg-active`。如需直接定制内部原生按钮样式，可使用 `::part(button)`。

### 非法的 variant/type 值与 ARIA 属性如何处理？

集合外的 `variant` 会回退到 `glass`，非法 `type` 会规范为 `button`。`aria-label`、`aria-expanded`、`aria-pressed` 与 `tabindex` 会委派到内部原生按钮，其他如 `aria-controls` 等属性保留在宿主上。按钮标签不会折行；宿主宽度被约束时标签以省略号收尾，前缀与后缀图标保持完整。
