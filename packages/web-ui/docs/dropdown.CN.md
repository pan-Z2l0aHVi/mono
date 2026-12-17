# Dropdown

[English](./dropdown.md) | 简体中文

dropdown 菜单，将 `trigger` 插槽与 overlay panel 内的菜单项、分隔线、分组标题及多级 submenu 组合在一起。

## 示例

### 基础用法

在 `trigger` 插槽中放入可交互元素，其余 `<web-ui-dropdown-item>` 与 `<web-ui-dropdown-divider>` 子元素作为菜单项渲染进 overlay panel。

```tsx
export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        操作
      </web-ui-button>
      <web-ui-dropdown-item value="edit">编辑</web-ui-dropdown-item>
      <web-ui-dropdown-item value="copy">复制</web-ui-dropdown-item>
      <web-ui-dropdown-item value="paste">粘贴</web-ui-dropdown-item>
      <web-ui-dropdown-divider></web-ui-dropdown-divider>
      <web-ui-dropdown-item value="delete" disabled>
        删除
      </web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">操作</web-ui-button>
    <web-ui-dropdown-item value="edit">编辑</web-ui-dropdown-item>
    <web-ui-dropdown-item value="copy">复制</web-ui-dropdown-item>
    <web-ui-dropdown-item value="paste">粘贴</web-ui-dropdown-item>
    <web-ui-dropdown-divider></web-ui-dropdown-divider>
    <web-ui-dropdown-item value="delete" disabled>删除</web-ui-dropdown-item>
  </web-ui-dropdown>
</template>
```

### 图标和快捷键

使用 `prefix` / `suffix` 插槽添加图标与快捷键文本，用 `<web-ui-dropdown-header>` 为分组加标题。

```tsx
import { lucideCopy, lucideTrash2 } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        文件
      </web-ui-button>
      <web-ui-dropdown-header>编辑</web-ui-dropdown-header>
      <web-ui-dropdown-item value="copy">
        <web-ui-icon slot="prefix" size={14} icon={lucideCopy}></web-ui-icon>复制
        <span slot="suffix" className="opacity-40">
          ⌘C
        </span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item value="delete" disabled>
        <web-ui-icon slot="prefix" size={14} icon={lucideTrash2}></web-ui-icon>删除
        <span slot="suffix" className="opacity-40">
          ⌘⌫
        </span>
      </web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">文件</web-ui-button>
    <web-ui-dropdown-header>编辑</web-ui-dropdown-header>
    <web-ui-dropdown-item value="copy">
      <web-ui-icon slot="prefix" :size="14" :icon="lucideCopy"></web-ui-icon>复制
      <span slot="suffix" class="opacity-40">⌘C</span>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item value="delete" disabled>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideTrash2"></web-ui-icon>删除
      <span slot="suffix" class="opacity-40">⌘⌫</span>
    </web-ui-dropdown-item>
  </web-ui-dropdown>
</template>

<script setup lang="ts">
import { lucideCopy, lucideTrash2 } from '@greypan/web-ui/icons'
</script>
```

### 多级子菜单

在菜单项上设置 `submenu` 并嵌套子项，悬停或按方向键即可展开多级 submenu。

```tsx
export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        文件
      </web-ui-button>
      <web-ui-dropdown-item submenu>
        新建
        <web-ui-dropdown-item submenu>
          办公文档
          <web-ui-dropdown-item value="word">Word 文档</web-ui-dropdown-item>
          <web-ui-dropdown-item value="excel">Excel 表格</web-ui-dropdown-item>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item submenu>
          代码文件
          <web-ui-dropdown-item value="typescript">TypeScript</web-ui-dropdown-item>
          <web-ui-dropdown-item value="python">Python</web-ui-dropdown-item>
        </web-ui-dropdown-item>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item value="export">导出</web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">文件</web-ui-button>
    <web-ui-dropdown-item submenu>
      新建
      <web-ui-dropdown-item submenu>
        办公文档
        <web-ui-dropdown-item value="word">Word 文档</web-ui-dropdown-item>
        <web-ui-dropdown-item value="excel">Excel 表格</web-ui-dropdown-item>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item submenu>
        代码文件
        <web-ui-dropdown-item value="typescript">TypeScript</web-ui-dropdown-item>
        <web-ui-dropdown-item value="python">Python</web-ui-dropdown-item>
      </web-ui-dropdown-item>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item value="export">导出</web-ui-dropdown-item>
  </web-ui-dropdown>
</template>
```

### 触发方式

通过空格或逗号分隔的 `trigger` 值（`click`、`hover`、`focus`、`none`）控制菜单的触发手势。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [last, setLast] = useState('—')

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-dropdown onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}>
          <web-ui-button slot="trigger" variant="secondary">
            点击菜单
          </web-ui-button>
          <web-ui-dropdown-item>编辑</web-ui-dropdown-item>
          <web-ui-dropdown-item>复制</web-ui-dropdown-item>
        </web-ui-dropdown>
        <web-ui-dropdown trigger="hover focus" onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}>
          <web-ui-button slot="trigger" variant="secondary">
            悬停或聚焦
          </web-ui-button>
          <web-ui-dropdown-item>编辑</web-ui-dropdown-item>
          <web-ui-dropdown-item>复制</web-ui-dropdown-item>
        </web-ui-dropdown>
      </div>
      <output className="text-sm text-(--wui-color-text-secondary)">最近一次 detail.open = {last}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-dropdown @open-change="last = $event.detail.open ? 'true' : 'false'">
        <web-ui-button slot="trigger" variant="secondary">点击菜单</web-ui-button>
        <web-ui-dropdown-item>编辑</web-ui-dropdown-item>
        <web-ui-dropdown-item>复制</web-ui-dropdown-item>
      </web-ui-dropdown>
      <web-ui-dropdown trigger="hover focus" @open-change="last = $event.detail.open ? 'true' : 'false'">
        <web-ui-button slot="trigger" variant="secondary">悬停或聚焦</web-ui-button>
        <web-ui-dropdown-item>编辑</web-ui-dropdown-item>
        <web-ui-dropdown-item>复制</web-ui-dropdown-item>
      </web-ui-dropdown>
    </div>
    <output class="text-sm text-(--wui-color-text-secondary)">最近一次 detail.open = {{ last }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const last = ref('—')
</script>
```

### 受控开启状态

绑定 `open` 并监听 `open-change` 回写状态，由外部完全控制菜单的展开与收起。

```tsx
import type { WebUiDropdownItem } from '@greypan/web-ui'
import { useCallback, useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [last, setLast] = useState('-')

  // menu item 打开时被迁进 portal panel，React 的 onClick 委托在根容器收不到；这里直接挂原生 click。
  const handleItemRef = useCallback((item: WebUiDropdownItem | null) => {
    if (!item) return
    const element = item
    const close = () => {
      setLast(element.textContent?.trim() || element.value)
      setOpen(false)
    }
    element.addEventListener('click', close)
    return () => element.removeEventListener('click', close)
  }, [])

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="secondary" onClick={() => setOpen(value => !value)}>
          {open ? '关闭菜单' : '打开菜单'}
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">
          状态：{open ? 'open' : 'closed'} · 最近选择：{last}
        </output>
      </div>

      <web-ui-dropdown open={open} onopen-change={event => setOpen(event.detail.open)}>
        <web-ui-button slot="trigger" variant="secondary">
          受控菜单
        </web-ui-button>
        <web-ui-dropdown-item ref={handleItemRef} value="edit">
          编辑
        </web-ui-dropdown-item>
        <web-ui-dropdown-item ref={handleItemRef} value="copy">
          复制
        </web-ui-dropdown-item>
        <web-ui-dropdown-item ref={handleItemRef} value="archive">
          归档
        </web-ui-dropdown-item>
      </web-ui-dropdown>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button variant="secondary" @click="open = !open">
        {{ open ? '关闭菜单' : '打开菜单' }}
      </web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">
        状态：{{ open ? 'open' : 'closed' }} · 最近选择：{{ last }}
      </output>
    </div>

    <web-ui-dropdown :open="open" @open-change="open = $event.detail.open">
      <web-ui-button slot="trigger" variant="secondary">受控菜单</web-ui-button>
      <web-ui-dropdown-item value="edit" @click="select('编辑')">编辑</web-ui-dropdown-item>
      <web-ui-dropdown-item value="copy" @click="select('复制')">复制</web-ui-dropdown-item>
      <web-ui-dropdown-item value="archive" @click="select('归档')">归档</web-ui-dropdown-item>
    </web-ui-dropdown>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
const last = ref('-')

function select(label: string) {
  last.value = label
  open.value = false
}
</script>
```

### 位置

设置 `placement`（默认 `bottom-start`）指定 panel 位置，视口空间不足时会自动翻转或平移。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-start gap-3">
      <web-ui-dropdown placement="bottom-start">
        <web-ui-button slot="trigger" variant="secondary">
          bottom-start（默认）
        </web-ui-button>
        <web-ui-dropdown-item>新建</web-ui-dropdown-item>
        <web-ui-dropdown-item>打开</web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown placement="bottom-end">
        <web-ui-button slot="trigger" variant="secondary">
          bottom-end
        </web-ui-button>
        <web-ui-dropdown-item>新建</web-ui-dropdown-item>
        <web-ui-dropdown-item>打开</web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown placement="top-start">
        <web-ui-button slot="trigger" variant="secondary">
          top-start
        </web-ui-button>
        <web-ui-dropdown-item>新建</web-ui-dropdown-item>
        <web-ui-dropdown-item>打开</web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown placement="top-end">
        <web-ui-button slot="trigger" variant="secondary">
          top-end
        </web-ui-button>
        <web-ui-dropdown-item>新建</web-ui-dropdown-item>
        <web-ui-dropdown-item>打开</web-ui-dropdown-item>
      </web-ui-dropdown>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-start gap-3">
    <web-ui-dropdown placement="bottom-start">
      <web-ui-button slot="trigger" variant="secondary">bottom-start（默认）</web-ui-button>
      <web-ui-dropdown-item>新建</web-ui-dropdown-item>
      <web-ui-dropdown-item>打开</web-ui-dropdown-item>
    </web-ui-dropdown>

    <web-ui-dropdown placement="bottom-end">
      <web-ui-button slot="trigger" variant="secondary">bottom-end</web-ui-button>
      <web-ui-dropdown-item>新建</web-ui-dropdown-item>
      <web-ui-dropdown-item>打开</web-ui-dropdown-item>
    </web-ui-dropdown>

    <web-ui-dropdown placement="top-start">
      <web-ui-button slot="trigger" variant="secondary">top-start</web-ui-button>
      <web-ui-dropdown-item>新建</web-ui-dropdown-item>
      <web-ui-dropdown-item>打开</web-ui-dropdown-item>
    </web-ui-dropdown>

    <web-ui-dropdown placement="top-end">
      <web-ui-button slot="trigger" variant="secondary">top-end</web-ui-button>
      <web-ui-dropdown-item>新建</web-ui-dropdown-item>
      <web-ui-dropdown-item>打开</web-ui-dropdown-item>
    </web-ui-dropdown>
  </div>
</template>
```

### 命令式调用

调用元素实例的 `show()` / `hide()` 程序化开合菜单，或设置 `disabled` 阻止触发与打开。

```tsx
import type { WebUiDropdown } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const menu = useRef<WebUiDropdown>(null)

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="secondary" onClick={() => menu.current?.show()}>
          调用 show()
        </web-ui-button>
        <web-ui-button variant="secondary" onClick={() => menu.current?.hide()}>
          调用 hide()
        </web-ui-button>
      </div>

      <div className="flex flex-wrap items-start gap-3">
        <web-ui-dropdown ref={menu}>
          <web-ui-button slot="trigger" variant="secondary">
            命令式菜单
          </web-ui-button>
          <web-ui-dropdown-item value="edit">编辑</web-ui-dropdown-item>
          <web-ui-dropdown-item submenu>
            更多
            <web-ui-dropdown-item value="archive">归档</web-ui-dropdown-item>
          </web-ui-dropdown-item>
        </web-ui-dropdown>

        <web-ui-dropdown disabled>
          <web-ui-button slot="trigger" variant="secondary">
            禁用菜单
          </web-ui-button>
          <web-ui-dropdown-item>不可打开</web-ui-dropdown-item>
        </web-ui-dropdown>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button variant="secondary" @click="menu?.show()">调用 show()</web-ui-button>
      <web-ui-button variant="secondary" @click="menu?.hide()">调用 hide()</web-ui-button>
    </div>

    <div class="flex flex-wrap items-start gap-3">
      <web-ui-dropdown ref="menu">
        <web-ui-button slot="trigger" variant="secondary">命令式菜单</web-ui-button>
        <web-ui-dropdown-item value="edit">编辑</web-ui-dropdown-item>
        <web-ui-dropdown-item submenu>
          更多
          <web-ui-dropdown-item value="archive">归档</web-ui-dropdown-item>
        </web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown disabled>
        <web-ui-button slot="trigger" variant="secondary">禁用菜单</web-ui-button>
        <web-ui-dropdown-item>不可打开</web-ui-dropdown-item>
      </web-ui-dropdown>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiDropdown } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const menu = useTemplateRef<WebUiDropdown>('menu')
</script>
```

### 长列表滚动

panel 高度超过默认 `280px` 上限时自动在内部垂直滚动，选项较少时则自适应高度。

```tsx
const timezones = [
  'UTC-08:00 太平洋时间',
  'UTC-07:00 山地时间',
  'UTC-06:00 中部时间',
  'UTC-05:00 东部时间',
  'UTC+00:00 伦敦',
  'UTC+01:00 巴黎 / 柏林',
  'UTC+02:00 开罗 / 雅典',
  'UTC+03:00 莫斯科 / 利雅得',
  'UTC+04:00 迪拜',
  'UTC+05:30 孟买',
  'UTC+07:00 曼谷 / 雅加达',
  'UTC+08:00 北京 / 上海 / 台北',
  'UTC+09:00 东京 / 首尔',
  'UTC+10:00 悉尼'
]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-dropdown>
        <web-ui-button slot="trigger" variant="secondary">
          少量选项（无滚动条）
        </web-ui-button>
        <web-ui-dropdown-item value="edit">编辑</web-ui-dropdown-item>
        <web-ui-dropdown-item value="copy">复制</web-ui-dropdown-item>
        <web-ui-dropdown-item value="archive">归档</web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown>
        <web-ui-button slot="trigger" variant="secondary">
          长列表菜单（超出 280px 滚动）
        </web-ui-button>
        {timezones.map(tz => (
          <web-ui-dropdown-item key={tz} value={tz}>
            {tz}
          </web-ui-dropdown-item>
        ))}
      </web-ui-dropdown>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">少量选项（无滚动条）</web-ui-button>
      <web-ui-dropdown-item value="edit">编辑</web-ui-dropdown-item>
      <web-ui-dropdown-item value="copy">复制</web-ui-dropdown-item>
      <web-ui-dropdown-item value="archive">归档</web-ui-dropdown-item>
    </web-ui-dropdown>

    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">长列表菜单（超出 280px 滚动）</web-ui-button>
      <web-ui-dropdown-item v-for="tz in timezones" :key="tz" :value="tz">{{ tz }}</web-ui-dropdown-item>
    </web-ui-dropdown>
  </div>
</template>

<script setup lang="ts">
const timezones = [
  'UTC-08:00 太平洋时间',
  'UTC-07:00 山地时间',
  'UTC-06:00 中部时间',
  'UTC-05:00 东部时间',
  'UTC+00:00 伦敦',
  'UTC+01:00 巴黎 / 柏林',
  'UTC+02:00 开罗 / 雅典',
  'UTC+03:00 莫斯科 / 利雅得',
  'UTC+04:00 迪拜',
  'UTC+05:30 孟买',
  'UTC+07:00 曼谷 / 雅加达',
  'UTC+08:00 北京 / 上海 / 台北',
  'UTC+09:00 东京 / 首尔',
  'UTC+10:00 悉尼'
]
</script>
```

## API

### 属性

| 名称             | 说明                                                                                      | 类型        | 默认值           |
| ---------------- | ----------------------------------------------------------------------------------------- | ----------- | ---------------- |
| `open`           | 菜单可见性。                                                                              | `boolean`   | `false`          |
| `disabled`       | 禁用状态。                                                                                | `boolean`   | `false`          |
| `match-width`    | 面板宽度匹配触发器宽度。                                                                  | `boolean`   | `false`          |
| `no-scroll-lock` | 打开时不锁定页面滚动。                                                                    | `boolean`   | `false`          |
| `placement`      | 面板位置，默认 `bottom-start`。                                                           | `Placement` | `'bottom-start'` |
| `offset`         | 与触发器的距离（px）。                                                                    | `number`    | `4`              |
| `trigger`        | 触发手势集合，空格或逗号分隔：`click`、`hover`、`focus`、`none`；读回为逗号分隔的规范串。 | `string`    | `'click'`        |
| `show-delay`     | 悬停打开的延迟（毫秒）；只影响 hover 来源。                                               | `number`    | `200`            |
| `hide-delay`     | 悬停收起的延迟（毫秒）；只影响 hover 来源。                                               | `number`    | `100`            |
| `isOpen`         | 菜单当前是否打开（只读）。                                                                | `boolean`   | —                |

### 事件

| 名称          | 说明                                                                                    |
| ------------- | --------------------------------------------------------------------------------------- |
| `open-change` | 手势或 `show()` / `hide()` 改变开合时派发，`detail.open` 是当前状态；写 `open` 不派发。 |

### Slot

| 名称      | 说明                     |
| --------- | ------------------------ |
| `trigger` | 触发器；请放可交互元素。 |

### 方法

| 名称       | 说明                                              |
| ---------- | ------------------------------------------------- |
| `show()`   | 打开菜单并派发 `open-change`；`none` 下同样可用。 |
| `hide()`   | 关闭全部层级并派发 `open-change`。                |
| `toggle()` | 按当前 `open` 切换，并派发 `open-change`。        |

### CSS 自定义属性

| 名称                        | 说明                                                           | 默认值                              |
| --------------------------- | -------------------------------------------------------------- | ----------------------------------- |
| `--wui-menu-max-height`     | 菜单滚动区域共享最大高度（适用于 `dropdown` / `context-menu`） | `280px`                             |
| `--wui-dropdown-max-height` | 下拉菜单滚动区域最大高度（覆盖 `--wui-menu-max-height`）       | `var(--wui-menu-max-height, 280px)` |
| `--wui-overlay-min-width`   | 面板最小宽度（设在宿主上时会级联作用于嵌套子菜单）             | `200px`                             |

## FAQ

### trigger 手势、延迟与 none 模式如何配合？

`trigger` 默认为 `click`，支持用空格或逗号组合 `click`、`hover`、`focus`、`none`。指针从 trigger 移入 panel 时 `hover` 菜单保持展开，`show-delay` / `hide-delay` 仅作用于 hover 来源的开合（点击、焦点与程序式调用立即生效）。点击外部关闭含 `click` 的菜单，失焦关闭含 `focus` 的菜单，Escape 关闭非 `none` 的菜单。`none` 不响应任何手势、外部点击、失焦或 Escape，仅受 `open` 与 `show()` / `hide()` 控制；与其他手势同时传入时按 `none` 处理。

### 为什么受控模式下点击菜单项不会自动关闭，或 React 的 onClick 不触发？

点击 `<web-ui-dropdown-item>` 不会自动关闭菜单，且直接写 `open` 是静默的（不会派发 `open-change`）。由于菜单打开时菜单项会被迁移进 portal panel，React 根容器的 `onClick` 事件委托无法收到点击，需通过 ref 挂原生 `click` 监听并在回调里更新 `open`。

### 菜单没有可见内容时会怎样？

根层没有任何可见的菜单项、divider 或 header（`hidden` 子树不计入）时，点击、键盘与悬停都不会展开菜单。`show()` 或直接写 `open` 仍可空开；若菜单打开期间最后一段可见内容消失，panel 会立即收起且不播放退场过渡。

### trigger 插槽在无障碍方面有什么要求？

请在 `trigger` 插槽的第一个元素位置放入可交互元素（如 `<web-ui-button>`）。组件会自动把 `aria-haspopup="menu"`、`aria-expanded` 与指向根 menu panel 的 `aria-controls` 回写到该元素上。
