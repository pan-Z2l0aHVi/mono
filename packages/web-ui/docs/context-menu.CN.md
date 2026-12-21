# Context Menu

[English](./context-menu.md) | 简体中文

通过右键（或可选的触屏长按）打开的模态上下文菜单，默认插槽的第一个子元素作为触发区域，其余子元素作为菜单项。

## 示例

### 基础用法

在第一个子元素内右键点击，即在光标位置打开上下文菜单。

```tsx
import {
  lucideClipboardPaste,
  lucideCopy,
  lucideDownload,
  lucideImage,
  lucidePencil,
  lucideTrash2
} from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-context-menu className="w-full max-w-xs">
      <div className="flex flex-col gap-2.5 rounded-[20px] border border-(--wui-color-border) bg-(--wui-color-surface) p-2 shadow-xs transition-colors hover:bg-(--wui-color-state-layer-hover)">
        <div className="flex h-32 w-full items-center justify-center rounded-xl bg-linear-to-br from-[#6366f1]/15 via-[#8b5cf6]/15 to-[#ec4899]/15 text-(--wui-color-accent)">
          <web-ui-icon icon={lucideImage} size={32}></web-ui-icon>
        </div>
        <div className="flex flex-col gap-0.5 px-1.5 pb-1">
          <span className="text-sm font-medium text-(--wui-color-text)">设计系统封面.png</span>
          <span className="text-xs text-(--wui-color-text-secondary)">3840 × 2160 · 4.2 MB · 右键展开操作</span>
        </div>
      </div>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideCopy}></web-ui-icon>复制
        <span slot="suffix" className="opacity-40">
          ⌘C
        </span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideClipboardPaste}></web-ui-icon>创建副本
        <span slot="suffix" className="opacity-40">
          ⌘D
        </span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucidePencil}></web-ui-icon>重命名
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideDownload}></web-ui-icon>下载原图
      </web-ui-dropdown-item>
      <web-ui-dropdown-divider></web-ui-dropdown-divider>
      <web-ui-dropdown-item disabled>
        <web-ui-icon slot="prefix" size={14} icon={lucideTrash2}></web-ui-icon>删除
        <span slot="suffix" className="opacity-40">
          ⌫
        </span>
      </web-ui-dropdown-item>
    </web-ui-context-menu>
  )
}
```

```vue
<template>
  <web-ui-context-menu class="w-full max-w-xs">
    <div
      class="flex flex-col gap-2.5 rounded-[20px] border border-(--wui-color-border) bg-(--wui-color-surface) p-2 shadow-xs transition-colors hover:bg-(--wui-color-state-layer-hover)"
    >
      <div
        class="flex h-32 w-full items-center justify-center rounded-xl bg-linear-to-br from-[#6366f1]/15 via-[#8b5cf6]/15 to-[#ec4899]/15 text-(--wui-color-accent)"
      >
        <web-ui-icon :icon="lucideImage" :size="32"></web-ui-icon>
      </div>
      <div class="flex flex-col gap-0.5 px-1.5 pb-1">
        <span class="text-sm font-medium text-(--wui-color-text)">设计系统封面.png</span>
        <span class="text-xs text-(--wui-color-text-secondary)">3840 × 2160 · 4.2 MB · 右键展开操作</span>
      </div>
    </div>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideCopy"></web-ui-icon>复制
      <span slot="suffix" class="opacity-40">⌘C</span>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideClipboardPaste"></web-ui-icon>创建副本
      <span slot="suffix" class="opacity-40">⌘D</span>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucidePencil"></web-ui-icon>重命名
    </web-ui-dropdown-item>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideDownload"></web-ui-icon>下载原图
    </web-ui-dropdown-item>
    <web-ui-dropdown-divider></web-ui-dropdown-divider>
    <web-ui-dropdown-item disabled>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideTrash2"></web-ui-icon>删除
      <span slot="suffix" class="opacity-40">⌫</span>
    </web-ui-dropdown-item>
  </web-ui-context-menu>
</template>

<script setup lang="ts">
import {
  lucideClipboardPaste,
  lucideCopy,
  lucideDownload,
  lucideImage,
  lucidePencil,
  lucideTrash2
} from '@greypan/web-ui/icons'
</script>
```

### 触摸长按

开启 `long-press` 并配置 `long-press-delay`，在触屏设备上按住即可打开菜单，不影响鼠标右键。

```tsx
import { lucideFileText, lucideFolder, lucidePencil } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-context-menu className="w-full max-w-sm" long-press long-press-delay={600}>
      <div className="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-3.5 shadow-xs">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-(--wui-color-state-layer-hover) text-(--wui-color-text-secondary)">
          <web-ui-icon icon={lucideFileText} size={18}></web-ui-icon>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-(--wui-color-text)">季度复盘笔记.md</span>
          <span className="text-xs text-(--wui-color-text-secondary)">触屏长按 600 ms 或鼠标右键打开</span>
        </div>
      </div>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucidePencil}></web-ui-icon>重命名
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideFolder}></web-ui-icon>移动到文件夹
      </web-ui-dropdown-item>
    </web-ui-context-menu>
  )
}
```

```vue
<template>
  <web-ui-context-menu class="w-full max-w-sm" long-press :long-press-delay="600">
    <div
      class="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-3.5 shadow-xs"
    >
      <div
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-(--wui-color-state-layer-hover) text-(--wui-color-text-secondary)"
      >
        <web-ui-icon :icon="lucideFileText" :size="18"></web-ui-icon>
      </div>
      <div class="flex flex-col gap-0.5">
        <span class="text-sm font-medium text-(--wui-color-text)">季度复盘笔记.md</span>
        <span class="text-xs text-(--wui-color-text-secondary)">触屏长按 600 ms 或鼠标右键打开</span>
      </div>
    </div>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucidePencil"></web-ui-icon>重命名
    </web-ui-dropdown-item>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideFolder"></web-ui-icon>移动到文件夹
    </web-ui-dropdown-item>
  </web-ui-context-menu>
</template>

<script setup lang="ts">
import { lucideFileText, lucideFolder, lucidePencil } from '@greypan/web-ui/icons'
</script>
```

### 长列表滚动

菜单高度超过默认 `280px` 上限时在面板内纵向滚动，短菜单保持自然贴合内容高度。

```tsx
import { lucideFile, lucideFolder } from '@greypan/web-ui/icons'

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
  '打开时间线',
  '删除'
]

export default function Demo() {
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      <web-ui-context-menu className="w-full">
        <div className="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs">
          <web-ui-icon icon={lucideFile} size={18} className="text-(--wui-color-text-secondary)"></web-ui-icon>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-(--wui-color-text)">快捷操作</span>
            <span className="text-xs text-(--wui-color-text-secondary)">右键展开 · 精简菜单</span>
          </div>
        </div>
        <web-ui-dropdown-item>重命名</web-ui-dropdown-item>
        <web-ui-dropdown-item>复制</web-ui-dropdown-item>
        <web-ui-dropdown-item>删除</web-ui-dropdown-item>
      </web-ui-context-menu>

      <web-ui-context-menu className="w-full">
        <div className="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs">
          <web-ui-icon icon={lucideFolder} size={18} className="text-(--wui-color-text-secondary)"></web-ui-icon>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-(--wui-color-text)">工作区目录</span>
            <span className="text-xs text-(--wui-color-text-secondary)">右键展开 · 超过 280px 滚动</span>
          </div>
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
        class="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs"
      >
        <web-ui-icon :icon="lucideFile" :size="18" class="text-(--wui-color-text-secondary)"></web-ui-icon>
        <div class="flex flex-col gap-0.5">
          <span class="text-sm font-medium text-(--wui-color-text)">快捷操作</span>
          <span class="text-xs text-(--wui-color-text-secondary)">右键展开 · 精简菜单</span>
        </div>
      </div>
      <web-ui-dropdown-item>重命名</web-ui-dropdown-item>
      <web-ui-dropdown-item>复制</web-ui-dropdown-item>
      <web-ui-dropdown-item>删除</web-ui-dropdown-item>
    </web-ui-context-menu>

    <web-ui-context-menu class="w-full">
      <div
        class="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs"
      >
        <web-ui-icon :icon="lucideFolder" :size="18" class="text-(--wui-color-text-secondary)"></web-ui-icon>
        <div class="flex flex-col gap-0.5">
          <span class="text-sm font-medium text-(--wui-color-text)">工作区目录</span>
          <span class="text-xs text-(--wui-color-text-secondary)">右键展开 · 超过 280px 滚动</span>
        </div>
      </div>
      <web-ui-dropdown-item v-for="action in actions" :key="action">{{ action }}</web-ui-dropdown-item>
    </web-ui-context-menu>
  </div>
</template>

<script setup lang="ts">
import { lucideFile, lucideFolder } from '@greypan/web-ui/icons'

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
  '打开时间线',
  '删除'
]
</script>
```

### 禁用与事件

设置 `disabled` 阻止右键与 `openAt()` 打开菜单，同时可监听 `open-change` 感知开关变化。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [disabled, setDisabled] = useState(false)
  const [last, setLast] = useState('—')

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <web-ui-context-menu
        className="w-full"
        disabled={disabled}
        onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}
      >
        <div className="flex items-center justify-between rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) px-4 py-3.5 text-sm text-(--wui-color-text)">
          <span>{disabled ? '菜单已禁用，右键不会触发' : '右键点击此卡片'}</span>
        </div>
        <web-ui-dropdown-item>编辑</web-ui-dropdown-item>
        <web-ui-dropdown-item>复制</web-ui-dropdown-item>
      </web-ui-context-menu>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="secondary" onClick={() => setDisabled(value => !value)}>
          {disabled ? '启用菜单' : '禁用菜单'}
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">open-change: detail.open = {last}</output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <web-ui-context-menu
      class="w-full"
      :disabled="disabled || undefined"
      @open-change="last = $event.detail.open ? 'true' : 'false'"
    >
      <div
        class="flex items-center justify-between rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) px-4 py-3.5 text-sm text-(--wui-color-text)"
      >
        <span>{{ disabled ? '菜单已禁用，右键不会触发' : '右键点击此卡片' }}</span>
      </div>
      <web-ui-dropdown-item>编辑</web-ui-dropdown-item>
      <web-ui-dropdown-item>复制</web-ui-dropdown-item>
    </web-ui-context-menu>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button variant="secondary" @click="disabled = !disabled">
        {{ disabled ? '启用菜单' : '禁用菜单' }}
      </web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">open-change: detail.open = {{ last }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const disabled = ref(false)
const last = ref('—')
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

| 名称                                  | 说明                                                                                   | 默认值                                                          |
| ------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `--wui-context-menu-safe-area-bottom` | 触屏菜单需要避开的底部内边距（可设为 `0px` 或覆写 `--wui-safe-area-bottom: 0px` 关闭） | `var(--wui-safe-area-bottom, env(safe-area-inset-bottom, 0px))` |
| `--wui-menu-max-height`               | 菜单滚动区域共享最大高度（适用于 `dropdown` / `context-menu`）                         | `280px`                                                         |
| `--wui-context-menu-max-height`       | 上下文菜单滚动区域最大高度（覆盖 `--wui-menu-max-height`）                             | `var(--wui-menu-max-height, 280px)`                             |
| `--wui-overlay-min-width`             | 面板最小宽度（设在宿主上时会级联作用于嵌套子菜单）                                     | `200px`                                                         |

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
