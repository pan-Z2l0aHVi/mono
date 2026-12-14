# Context Menu

[English](./context-menu.md) | 简体中文

右键打开的上下文菜单。默认插槽的第一个子元素是触发区域，其余子元素是菜单项（`<web-ui-dropdown-item>` 等）。打开期间菜单是模态的，点空白只会关掉菜单。

## 示例

### 基础用法

默认插槽的第一个元素是触发区域，其余子元素是菜单项。在触发区内右键，菜单从光标位置展开。`prefix` / `suffix` 插槽放图标与快捷键提示；`disabled` 的项留在菜单里但不能选中。

`open-change` 报告开合，`detail.open` 是当时状态。点空白、按 Escape 或激活某一项都会关掉菜单，并再派发一次。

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

`long-press` 是触屏的可选行为：按住 `long-press-delay`（这里 600 ms）后打开菜单，菜单从按点向下展开；按住期间滚动会取消。它只响应触屏，鼠标右键仍然使用原生 `contextmenu`。长按打开后，浏览器为同一次触摸补发的 `contextmenu` 与 `click` 会被忽略，因此菜单不会重复打开，也不会立刻关掉刚打开的菜单。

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

`disabled` 只抑制菜单行为：右键不打开，触发区本身不置灰，颜色也不变。禁用上下文菜单不等于禁用触发区，视觉上的禁用态请在你自己的内容里表达。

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

菜单面板默认最大高度为 `280px`。菜单项较少时按内容高度自适应且不出现滚动条，超出后自动启用纵向滚动。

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

### 行为说明

菜单项：`web-ui-dropdown-item`、`web-ui-dropdown-divider`、`web-ui-dropdown-header`。支持键盘导航与子菜单悬停。

触发区域获得键盘焦点时，长按空格 500ms 或按 ContextMenu 键可打开菜单。短按空格保留触发区域原有操作；嵌套的交互控件和编辑区域保留自身的空格行为。

菜单打开期间是模态的：下层页面收不到任何指针事件，所以点外面只会关掉菜单，不会顺带激活下面的那一行、复选框或链接。菜单项激活后有一段约 160ms 的退场过渡，这期间下层页面重新可点。

`long-press` 是可选行为，且只针对触屏：按住 `long-press-delay`（默认 `500` ms）后打开菜单，打开方式与右键相同。按住期间滚动会取消，不会误开。浏览器为同一次按住补发的 `contextmenu` 与 `click` 会被忽略，因此菜单不会重复打开，也不会立刻关掉刚打开的菜单。

`long-press` 打开的菜单从按点向下展开，并在水平方向居中于按点。下方空间不够时，菜单翻到按点上方，同时被夹回视口内，并避开 `--wui-context-menu-safe-area-bottom` 预留的底部区域，避免最下面一项落进主屏幕指示条。

区分依据是输入方式，不是视口宽度：窄窗口里的鼠标右键仍然贴着光标左上角展开。

`disabled` 只抑制菜单行为：右键与 `openAt()` 都不打开菜单。它也不会给默认插槽里的内容置灰或改色。禁用上下文菜单不等于禁用触发区，需要视觉上的禁用态请在你自己的内容里表达。

菜单打开期间，可以安全地用条件渲染（如 Vue `v-if`）切换、移动或删除菜单项，不必把它们重新插回宿主元素。

关闭时，焦点回到菜单打开前持有焦点的元素。菜单项激活是唯一会提前交还焦点的路径：点击那一刻就交还，之后不再干预。因此如果回调把焦点移到别处（例如就地进入编辑态），焦点会留在那里。关闭过程也不会把焦点从新的焦点目标上移开，所以按失焦提交的组件不会因此提交一次没有改过的编辑。
