# Context Menu

[English](./context-menu.md) | 简体中文

通过右键（或可选的触屏长按）打开的模态上下文菜单，默认插槽的第一个子元素作为触发区域，其余子元素作为菜单项。

## 示例

### 基础用法

在默认插槽的第一个元素区域内右键即可在光标处打开菜单，并通过 `open-change` 监听开合状态。

```tsx
import { lucideClipboardPaste, lucideCopy, lucideTrash2 } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [count, setCount] = useState(0)
  const [last, setLast] = useState('-')

  return (
    <div className="flex w-full flex-col items-start gap-3">
      <web-ui-context-menu
        className="w-full"
        onopen-change={event => {
          setCount(value => value + 1)
          setLast(event.detail.open ? 'true' : 'false')
        }}
      >
        <div className="flex h-32 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)">
          在此区域右键点击
        </div>
        <web-ui-dropdown-item>
          <web-ui-icon slot="prefix" size={14} icon={lucideCopy}></web-ui-icon>复制
          <span slot="suffix" className="opacity-40">
            ⌘C
          </span>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item>
          <web-ui-icon slot="prefix" size={14} icon={lucideClipboardPaste}></web-ui-icon>粘贴
          <span slot="suffix" className="opacity-40">
            ⌘V
          </span>
        </web-ui-dropdown-item>
        <web-ui-dropdown-divider></web-ui-dropdown-divider>
        <web-ui-dropdown-item disabled>
          <web-ui-icon slot="prefix" size={14} icon={lucideTrash2}></web-ui-icon>删除
          <span slot="suffix" className="opacity-40">
            ⌫
          </span>
        </web-ui-dropdown-item>
      </web-ui-context-menu>
      <output className="text-sm text-(--wui-color-text-secondary)">
        open-change：{count} 次 · 最后一次 detail.open = {last}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col items-start gap-3">
    <web-ui-context-menu class="w-full" @open-change="onOpenChange">
      <div
        class="flex h-32 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)"
      >
        在此区域右键点击
      </div>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" :size="14" :icon="lucideCopy"></web-ui-icon>复制
        <span slot="suffix" class="opacity-40">⌘C</span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" :size="14" :icon="lucideClipboardPaste"></web-ui-icon>粘贴
        <span slot="suffix" class="opacity-40">⌘V</span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-divider></web-ui-dropdown-divider>
      <web-ui-dropdown-item disabled>
        <web-ui-icon slot="prefix" :size="14" :icon="lucideTrash2"></web-ui-icon>删除
        <span slot="suffix" class="opacity-40">⌫</span>
      </web-ui-dropdown-item>
    </web-ui-context-menu>
    <output class="text-sm text-(--wui-color-text-secondary)">
      open-change：{{ count }} 次 · 最后一次 detail.open = {{ last }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiContextMenu, WebUiEvent } from '@greypan/web-ui'
import { lucideClipboardPaste, lucideCopy, lucideTrash2 } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const count = ref(0)
const last = ref('-')

function onOpenChange(event: WebUiEvent<WebUiContextMenu, 'open-change'>) {
  count.value += 1
  last.value = event.detail.open ? 'true' : 'false'
}
</script>
```

### 触摸长按

开启 `long-press` 并配置 `long-press-delay` 可在触屏设备上通过长按打开菜单，不影响鼠标右键。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [count, setCount] = useState(0)
  const [last, setLast] = useState('-')

  return (
    <div className="flex w-full flex-col items-start gap-3">
      <web-ui-context-menu
        className="w-full"
        long-press
        long-press-delay={600}
        onopen-change={event => {
          setCount(value => value + 1)
          setLast(event.detail.open ? 'true' : 'false')
        }}
      >
        <div className="flex h-32 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)">
          在此区域按住 600 ms（触屏）
        </div>
        <web-ui-dropdown-item>重命名</web-ui-dropdown-item>
        <web-ui-dropdown-item>移动</web-ui-dropdown-item>
      </web-ui-context-menu>
      <output className="text-sm text-(--wui-color-text-secondary)">
        open-change：{count} 次 · 最后一次 detail.open = {last}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col items-start gap-3">
    <web-ui-context-menu class="w-full" long-press :long-press-delay="600" @open-change="onOpenChange">
      <div
        class="flex h-32 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)"
      >
        在此区域按住 600 ms（触屏）
      </div>
      <web-ui-dropdown-item>重命名</web-ui-dropdown-item>
      <web-ui-dropdown-item>移动</web-ui-dropdown-item>
    </web-ui-context-menu>
    <output class="text-sm text-(--wui-color-text-secondary)">
      open-change：{{ count }} 次 · 最后一次 detail.open = {{ last }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiContextMenu, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const count = ref(0)
const last = ref('-')

function onOpenChange(event: WebUiEvent<WebUiContextMenu, 'open-change'>) {
  count.value += 1
  last.value = event.detail.open ? 'true' : 'false'
}
</script>
```

### 禁用

设置 `disabled` 会阻止右键与 `openAt()` 打开菜单，但不会改变触发区域自身的外观。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [disabled, setDisabled] = useState(false)
  const [count, setCount] = useState(0)
  const [last, setLast] = useState('-')

  return (
    <div className="flex w-full flex-col items-start gap-3">
      <web-ui-context-menu
        className="w-full"
        disabled={disabled}
        onopen-change={event => {
          setCount(value => value + 1)
          setLast(event.detail.open ? 'true' : 'false')
        }}
      >
        <div className="flex h-32 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)">
          {disabled ? 'menu 已禁用：右键不打开' : '在此区域右键点击'}
        </div>
        <web-ui-dropdown-item>编辑</web-ui-dropdown-item>
        <web-ui-dropdown-item>复制</web-ui-dropdown-item>
      </web-ui-context-menu>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="secondary" onClick={() => setDisabled(value => !value)}>
          {disabled ? '启用菜单' : '禁用菜单'}
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">
          disabled = {String(disabled)} · open-change：{count} 次 · 最后一次 detail.open = {last}
        </output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col items-start gap-3">
    <web-ui-context-menu class="w-full" :disabled="disabled" @open-change="onOpenChange">
      <div
        class="flex h-32 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)"
      >
        {{ disabled ? 'menu 已禁用：右键不打开' : '在此区域右键点击' }}
      </div>
      <web-ui-dropdown-item>编辑</web-ui-dropdown-item>
      <web-ui-dropdown-item>复制</web-ui-dropdown-item>
    </web-ui-context-menu>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button variant="secondary" @click="disabled = !disabled">
        {{ disabled ? '启用菜单' : '禁用菜单' }}
      </web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">
        disabled = {{ disabled }} · open-change：{{ count }} 次 · 最后一次 detail.open = {{ last }}
      </output>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiContextMenu, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const disabled = ref(false)
const count = ref(0)
const last = ref('-')

function onOpenChange(event: WebUiEvent<WebUiContextMenu, 'open-change'>) {
  count.value += 1
  last.value = event.detail.open ? 'true' : 'false'
}
</script>
```

### 长列表滚动

菜单面板默认最大高度为 `280px`，超出时自动启用纵向滚动，较短时按内容高度自适应。

```tsx
const actions = [
  '新建文件',
  '新建文件夹',
  '重命名',
  '复制路径',
  '复制相对路径',
  '在访达中显示',
  '在终端中打开',
  '剪切',
  '复制',
  '粘贴',
  '格式化文档',
  '查找所有引用',
  '查看时间线',
  '删除'
]

export default function Demo() {
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      <web-ui-context-menu className="w-full">
        <div className="flex h-28 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)">
          短菜单（右键，无滚动条）
        </div>
        <web-ui-dropdown-item>重命名</web-ui-dropdown-item>
        <web-ui-dropdown-item>复制</web-ui-dropdown-item>
        <web-ui-dropdown-item>删除</web-ui-dropdown-item>
      </web-ui-context-menu>

      <web-ui-context-menu className="w-full">
        <div className="flex h-28 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)">
          长菜单（右键，超出 280px 滚动）
        </div>
        {actions.map(action => (
          <web-ui-dropdown-item key={action}>{action}</web-ui-dropdown-item>
        ))}
      </web-ui-context-menu>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full gap-3 sm:grid-cols-2">
    <web-ui-context-menu class="w-full">
      <div
        class="flex h-28 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)"
      >
        短菜单（右键，无滚动条）
      </div>
      <web-ui-dropdown-item>重命名</web-ui-dropdown-item>
      <web-ui-dropdown-item>复制</web-ui-dropdown-item>
      <web-ui-dropdown-item>删除</web-ui-dropdown-item>
    </web-ui-context-menu>

    <web-ui-context-menu class="w-full">
      <div
        class="flex h-28 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)"
      >
        长菜单（右键，超出 280px 滚动）
      </div>
      <web-ui-dropdown-item v-for="action in actions" :key="action">{{ action }}</web-ui-dropdown-item>
    </web-ui-context-menu>
  </div>
</template>

<script setup lang="ts">
const actions = [
  '新建文件',
  '新建文件夹',
  '重命名',
  '复制路径',
  '复制相对路径',
  '在访达中显示',
  '在终端中打开',
  '剪切',
  '复制',
  '粘贴',
  '格式化文档',
  '查找所有引用',
  '查看时间线',
  '删除'
]
</script>
```

## API

### 属性

| 名称               | 说明                                                         | 类型      | 默认值  |
| ------------------ | ------------------------------------------------------------ | --------- | ------- |
| `disabled`         | 右键与 `openAt()` 都不打开菜单，不做视觉置灰。               | `boolean` | `false` |
| `no-scroll-lock`   | 打开时允许背景滚动。                                         | `boolean` | `false` |
| `long-press`       | 触屏长按打开菜单（需显式开启；鼠标始终使用 `contextmenu`）。 | `boolean` | `false` |
| `long-press-delay` | 长按触发前需按住的时长（ms）。                               | `number`  | `500`   |

### 事件

| 名称          | 说明                                 |
| ------------- | ------------------------------------ |
| `open-change` | 菜单开合，`detail.open` 为当前状态。 |

### Slot

| 名称      | 说明                                     |
| --------- | ---------------------------------------- |
| `default` | 第一个元素是触发区域，其余元素是菜单项。 |

### 方法

| 名称           | 说明                                                             |
| -------------- | ---------------------------------------------------------------- |
| `openAt(x, y)` | 在视口坐标 `(x, y)` 处打开菜单；命令式打开不派发 `open-change`。 |
| `close()`      | 关闭菜单；命令式关闭不派发 `open-change`。                       |

### CSS 自定义属性

| 名称                                  | 说明                                                           | 默认值                              |
| ------------------------------------- | -------------------------------------------------------------- | ----------------------------------- |
| `--wui-context-menu-safe-area-bottom` | 触屏菜单需要避开的底部内边距                                   | `env(safe-area-inset-bottom, 0px)`  |
| `--wui-menu-max-height`               | 菜单滚动区域共享最大高度（适用于 `dropdown` / `context-menu`） | `280px`                             |
| `--wui-context-menu-max-height`       | 上下文菜单滚动区域最大高度（覆盖 `--wui-menu-max-height`）     | `var(--wui-menu-max-height, 280px)` |
| `--wui-overlay-min-width`             | 面板最小宽度（设在宿主上时会级联作用于嵌套子菜单）             | `200px`                             |

## FAQ

### 支持哪些菜单项组件，键盘用户如何打开菜单？

在触发元素之后可放入 `<web-ui-dropdown-item>`、`<web-ui-dropdown-divider>` 和 `<web-ui-dropdown-header>`，支持键盘导航与子菜单悬停。触发区域获得键盘焦点时，长按空格 `500ms` 或按 ContextMenu 键可打开菜单；短按空格保留触发区原有操作，嵌套交互控件与编辑区域内的空格行为不受影响。

### 触屏 long-press 与鼠标右键的定位和触发有什么区别？

`long-press` 仅对触屏生效且需显式开启：按住 `long-press-delay`（默认 `500ms`）后菜单在按点下方水平居中展开，下方空间不足时翻转到按点上方并避开 `--wui-context-menu-safe-area-bottom`。按住期间滚动会取消触发，浏览器为同一次触摸补发的 `contextmenu` 与 `click` 会被忽略。鼠标右键始终依据输入方式贴着光标左上角展开，不受视口宽度影响。

### 为什么点击空白处只会关闭菜单，且 disabled 不会让触发区置灰？

菜单打开期间为模态状态，下层页面收不到指针事件，因此点空白只会关菜单而不会误触底部的列表行、复选框或链接；激活菜单项后有约 `160ms` 的退场过渡，期间下层页面恢复可点击。`disabled` 只抑制右键与 `openAt()` 打开菜单，不会给触发区置灰，如需禁用外观请在触发区内容上自行控制。

### 菜单打开期间能否动态增删或条件渲染菜单项？

可以。在菜单打开期间使用条件渲染（例如 Vue `v-if`）切换、移动或删除菜单项是安全的，不需要手动将节点重新插回宿主。

### 关闭菜单或点击菜单项时焦点如何恢复？

菜单关闭时焦点会回到打开前持有焦点的元素。点击菜单项激活时会提前在点击当下交还焦点，之后不再干预；因此如果回调把焦点移到新目标（例如进入行内编辑输入框），焦点会停留在新目标上，也不会误触按失焦提交的逻辑。
