# Layout

[English](./layout.md) | 简体中文

响应式应用外壳页面布局，提供可选全宽 banner、支持折叠/调宽/悬浮的桌面端 sidebar，以及移动端 drawer。

## 示例

### 基础用法

在限高容器内组合 `banner`、带 `header-glow` 的 `header`、`sidebar`、默认内容区与 `tabbar` 五个插槽。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <div className="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]">
      <web-ui-layout header-glow sidebarOpen={open} onsidebar-open-change={event => setOpen(event.detail.open)}>
        <div
          slot="banner"
          className="flex items-center justify-center bg-(--wui-color-accent) px-4 py-2 text-sm text-(--wui-color-on-accent)"
        >
          全宽 Banner
        </div>
        <div slot="header" className="flex items-center px-4 py-2 text-sm font-medium">
          Header
        </div>
        <nav slot="sidebar" className="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
          <span className="rounded-md p-2 text-sm">Overview</span>
          <span className="rounded-md p-2 text-sm">Components</span>
          <span className="rounded-md p-2 text-sm">Theme</span>
        </nav>
        <div className="p-4">
          <p className="m-0 text-sm">正文区随内层滚动条滚动，header 与 tabbar 各贴在容器上下缘。</p>
          <div className="mt-3 h-[420px] rounded-md bg-(--wui-color-surface-control)" />
        </div>
        <div slot="tabbar" className="flex justify-center p-2">
          <div className="w-full max-w-64 rounded-full border border-(--wui-color-border) bg-(--wui-color-surface) px-6 py-2 text-center text-xs shadow-lg">
            Tabbar
          </div>
        </div>
      </web-ui-layout>
    </div>
  )
}
```

```vue
<template>
  <div
    class="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]"
  >
    <web-ui-layout header-glow :sidebarOpen="open" @sidebar-open-change="open = $event.detail.open">
      <div
        slot="banner"
        class="flex items-center justify-center bg-(--wui-color-accent) px-4 py-2 text-sm text-(--wui-color-on-accent)"
      >
        全宽 Banner
      </div>
      <div slot="header" class="flex items-center px-4 py-2 text-sm font-medium">Header</div>
      <nav slot="sidebar" class="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
        <span class="rounded-md p-2 text-sm">Overview</span>
        <span class="rounded-md p-2 text-sm">Components</span>
        <span class="rounded-md p-2 text-sm">Theme</span>
      </nav>
      <div class="p-4">
        <p class="m-0 text-sm">正文区随内层滚动条滚动，header 与 tabbar 各贴在容器上下缘。</p>
        <div class="mt-3 h-[420px] rounded-md bg-(--wui-color-surface-control)" />
      </div>
      <div slot="tabbar" class="flex justify-center p-2">
        <div
          class="w-full max-w-64 rounded-full border border-(--wui-color-border) bg-(--wui-color-surface) px-6 py-2 text-center text-xs shadow-lg"
        >
          Tabbar
        </div>
      </div>
    </web-ui-layout>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### 无侧边栏

设置 `no-sidebar` 移除 sidebar、toggle 与移动端 drawer，让内容列占满整行。

```tsx
import { lucideFileText, lucideHouse, lucideShoppingCart, lucideUser } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [tab, setTab] = useState('home')

  return (
    <div className="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]">
      <web-ui-layout no-sidebar header-glow>
        <div slot="header" className="flex items-center px-4 py-2 text-sm font-medium">
          Header
        </div>
        <div className="p-4">
          <p className="m-0 text-sm">no-sidebar 下没有 aside、开关和 Drawer，内容列占满整行。</p>
          <div className="mt-3 h-[420px] rounded-md bg-(--wui-color-surface-control)" />
        </div>
        <div slot="tabbar" className="flex justify-center p-2">
          <web-ui-segmented aria-label="底部导航" value={tab} onInput={event => setTab(event.currentTarget.value)}>
            <web-ui-segmented-trigger value="home" aria-label="首页">
              <web-ui-icon icon={lucideHouse} />
            </web-ui-segmented-trigger>
            <web-ui-segmented-trigger value="orders" aria-label="订单">
              <web-ui-icon icon={lucideFileText} />
            </web-ui-segmented-trigger>
            <web-ui-segmented-trigger value="cart" aria-label="购物车">
              <web-ui-icon icon={lucideShoppingCart} />
            </web-ui-segmented-trigger>
            <web-ui-segmented-trigger value="account" aria-label="我">
              <web-ui-icon icon={lucideUser} />
            </web-ui-segmented-trigger>
          </web-ui-segmented>
        </div>
      </web-ui-layout>
    </div>
  )
}
```

```vue
<template>
  <div
    class="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]"
  >
    <web-ui-layout no-sidebar header-glow>
      <div slot="header" class="flex items-center px-4 py-2 text-sm font-medium">Header</div>
      <div class="p-4">
        <p class="m-0 text-sm">no-sidebar 下没有 aside、开关和 Drawer，内容列占满整行。</p>
        <div class="mt-3 h-[420px] rounded-md bg-(--wui-color-surface-control)" />
      </div>
      <div slot="tabbar" class="flex justify-center p-2">
        <web-ui-segmented aria-label="底部导航" :value="tab" @input="tab = $event.currentTarget.value">
          <web-ui-segmented-trigger value="home" aria-label="首页"
            ><web-ui-icon :icon="lucideHouse"
          /></web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="orders" aria-label="订单"
            ><web-ui-icon :icon="lucideFileText"
          /></web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="cart" aria-label="购物车"
            ><web-ui-icon :icon="lucideShoppingCart"
          /></web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="account" aria-label="我"
            ><web-ui-icon :icon="lucideUser"
          /></web-ui-segmented-trigger>
        </web-ui-segmented>
      </div>
    </web-ui-layout>
  </div>
</template>

<script setup lang="ts">
import { lucideFileText, lucideHouse, lucideShoppingCart, lucideUser } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const tab = ref('home')
</script>
```

### 可折叠侧边栏

开启 `sidebar-collapsible` 并通过 `sidebar-collapsed-change` 回写 `sidebar-collapsed`，控制桌面端 sidebar 折叠。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [collapsed, setCollapsed] = useState(false)
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col gap-3">
      <div className="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]">
        <web-ui-layout
          sidebarCollapsible
          sidebarCollapsed={collapsed}
          onsidebar-collapsed-change={event => setCollapsed(event.detail.collapsed)}
          sidebarOpen={open}
          onsidebar-open-change={event => setOpen(event.detail.open)}
        >
          <nav slot="sidebar" className="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
            <span className="truncate rounded-md p-2 text-sm">Overview</span>
            <span className="truncate rounded-md p-2 text-sm">Components</span>
            <span className="truncate rounded-md p-2 text-sm">Theme</span>
            <span className="truncate rounded-md p-2 text-sm">Settings</span>
          </nav>
          <div className="p-4">
            <p className="m-0 text-sm">点侧边栏底部的按钮收起 / 展开，layout 只把桌面端 aside 收窄到 60px。</p>
          </div>
        </web-ui-layout>
      </div>
      <p className="text-sm text-(--wui-color-text-secondary)">sidebar-collapsed：{collapsed ? 'true' : 'false'}</p>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <div
      class="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]"
    >
      <web-ui-layout
        sidebar-collapsible
        :sidebarCollapsed="collapsed"
        @sidebar-collapsed-change="collapsed = $event.detail.collapsed"
        :sidebarOpen="open"
        @sidebar-open-change="open = $event.detail.open"
      >
        <nav slot="sidebar" class="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
          <span class="truncate rounded-md p-2 text-sm">Overview</span>
          <span class="truncate rounded-md p-2 text-sm">Components</span>
          <span class="truncate rounded-md p-2 text-sm">Theme</span>
          <span class="truncate rounded-md p-2 text-sm">Settings</span>
        </nav>
        <div class="p-4">
          <p class="m-0 text-sm">点侧边栏底部的按钮收起 / 展开，layout 只把桌面端 aside 收窄到 60px。</p>
        </div>
      </web-ui-layout>
    </div>
    <p class="text-sm text-(--wui-color-text-secondary)">sidebar-collapsed：{{ collapsed ? 'true' : 'false' }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const collapsed = ref(false)
const open = ref(false)
</script>
```

### 拖拽调整尺寸

开启 `sidebar-resizable` 并配合 `sidebar-min-width` 与 `sidebar-max-width`，支持拖拽或键盘调整桌面端 sidebar 宽度。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [width, setWidth] = useState('240px')
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col gap-3">
      <div className="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]">
        <web-ui-layout
          sidebar-resizable
          sidebarWidth={width}
          sidebar-min-width="160px"
          sidebar-max-width="360px"
          onsidebar-width-change={event => setWidth(event.detail.width)}
          sidebarOpen={open}
          onsidebar-open-change={event => setOpen(event.detail.open)}
        >
          <nav slot="sidebar" className="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
            <span className="rounded-md p-2 text-sm">Overview</span>
            <span className="rounded-md p-2 text-sm">Components</span>
            <span className="rounded-md p-2 text-sm">Theme</span>
          </nav>
          <div className="p-4">
            <p className="m-0 text-sm">
              拖桌面端侧边栏右缘的 handle 改宽；聚焦后用 ←/→ 步进（Shift 加速）、Home/End 跳到边界，立即生效。
            </p>
          </div>
        </web-ui-layout>
      </div>
      <p className="text-sm text-(--wui-color-text-secondary)">sidebar-width：{width}</p>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <div
      class="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]"
    >
      <web-ui-layout
        sidebar-resizable
        :sidebarWidth="width"
        sidebar-min-width="160px"
        sidebar-max-width="360px"
        @sidebar-width-change="width = $event.detail.width"
        :sidebarOpen="open"
        @sidebar-open-change="open = $event.detail.open"
      >
        <nav slot="sidebar" class="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
          <span class="rounded-md p-2 text-sm">Overview</span>
          <span class="rounded-md p-2 text-sm">Components</span>
          <span class="rounded-md p-2 text-sm">Theme</span>
        </nav>
        <div class="p-4">
          <p class="m-0 text-sm">
            拖桌面端侧边栏右缘的 handle 改宽；聚焦后用 ←/→ 步进（Shift 加速）、Home/End 跳到边界，立即生效。
          </p>
        </div>
      </web-ui-layout>
    </div>
    <p class="text-sm text-(--wui-color-text-secondary)">sidebar-width：{{ width }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const width = ref('240px')
const open = ref(false)
</script>
```

### 悬浮侧边栏

开启 `sidebar-overlay` 让桌面端 sidebar 悬浮在全幅内容上方，并通过 `--wui-layout-sidebar-inset` 自动避让 `header` 与 `footer`。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [overlay, setOverlay] = useState(true)
  const [collapsed, setCollapsed] = useState(false)
  const [width, setWidth] = useState('220px')
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col gap-3">
      <div className="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]">
        <web-ui-layout
          header-glow
          sidebar-collapsible
          sidebar-resizable
          sidebar-min-width="160px"
          sidebar-max-width="320px"
          sidebarOverlay={overlay}
          sidebarCollapsed={collapsed}
          sidebarWidth={width}
          sidebarOpen={open}
          onsidebar-collapsed-change={event => setCollapsed(event.detail.collapsed)}
          onsidebar-width-change={event => setWidth(event.detail.width)}
          onsidebar-open-change={event => setOpen(event.detail.open)}
        >
          <div slot="header" className="flex items-center justify-between px-4 py-2 text-sm font-medium">
            <span>头部（自动避让）</span>
            <span className="text-xs text-(--wui-color-text-secondary)">
              {overlay ? 'sidebar-overlay' : '标准分栏'}
            </span>
          </div>
          <nav slot="sidebar" className="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
            <span className="truncate rounded-md p-2 text-sm">画布</span>
            <span className="truncate rounded-md p-2 text-sm">图层</span>
            <span className="truncate rounded-md p-2 text-sm">节点</span>
          </nav>
          <div
            className="flex min-h-[380px] items-center justify-center p-6"
            style={{
              paddingLeft: 'calc(var(--wui-layout-sidebar-inset, 0px) + 24px)',
              backgroundImage:
                'radial-gradient(circle at 20% 25%, color-mix(in srgb, var(--wui-color-accent) 22%, transparent), transparent 55%), radial-gradient(color-mix(in srgb, var(--wui-color-border) 80%, transparent) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 20px 20px'
            }}
          >
            <div className="max-w-xs rounded-xl border border-(--wui-color-border) bg-(--wui-color-surface)/90 p-4 text-center shadow-sm backdrop-blur-md">
              <p className="m-0 text-sm font-medium">全幅内容画布</p>
              <p className="mt-1 mb-0 text-xs text-(--wui-color-text-secondary)">
                背景无缝铺至悬浮侧边栏下方，卡片通过 <code>--wui-layout-sidebar-inset</code> 在未遮挡区域内保持居中。
              </p>
            </div>
          </div>
        </web-ui-layout>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm text-(--wui-color-text-secondary)">
        <web-ui-button onClick={() => setOverlay(prev => !prev)}>
          {overlay ? '关闭 sidebar-overlay' : '开启 sidebar-overlay'}
        </web-ui-button>
        <span>
          sidebar-overlay：{overlay ? 'true' : 'false'} · 宽度：{collapsed ? '60px' : width}
        </span>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <div
      class="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]"
    >
      <web-ui-layout
        header-glow
        sidebar-collapsible
        sidebar-resizable
        sidebar-min-width="160px"
        sidebar-max-width="320px"
        :sidebarOverlay="overlay"
        :sidebarCollapsed="collapsed"
        :sidebarWidth="width"
        :sidebarOpen="open"
        @sidebar-collapsed-change="collapsed = $event.detail.collapsed"
        @sidebar-width-change="width = $event.detail.width"
        @sidebar-open-change="open = $event.detail.open"
      >
        <div slot="header" class="flex items-center justify-between px-4 py-2 text-sm font-medium">
          <span>头部（自动避让）</span>
          <span class="text-xs text-(--wui-color-text-secondary)">{{ overlay ? 'sidebar-overlay' : '标准分栏' }}</span>
        </div>
        <nav slot="sidebar" class="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
          <span class="truncate rounded-md p-2 text-sm">画布</span>
          <span class="truncate rounded-md p-2 text-sm">图层</span>
          <span class="truncate rounded-md p-2 text-sm">节点</span>
        </nav>
        <div
          class="flex min-h-[380px] items-center justify-center p-6"
          :style="{
            paddingLeft: 'calc(var(--wui-layout-sidebar-inset, 0px) + 24px)',
            backgroundImage:
              'radial-gradient(circle at 20% 25%, color-mix(in srgb, var(--wui-color-accent) 22%, transparent), transparent 55%), radial-gradient(color-mix(in srgb, var(--wui-color-border) 80%, transparent) 1px, transparent 1px)',
            backgroundSize: '100% 100%, 20px 20px'
          }"
        >
          <div
            class="max-w-xs rounded-xl border border-(--wui-color-border) bg-(--wui-color-surface)/90 p-4 text-center shadow-sm backdrop-blur-md"
          >
            <p class="m-0 text-sm font-medium">全幅内容画布</p>
            <p class="mt-1 mb-0 text-xs text-(--wui-color-text-secondary)">
              背景无缝铺至悬浮侧边栏下方，卡片通过 <code>--wui-layout-sidebar-inset</code> 在未遮挡区域内保持居中。
            </p>
          </div>
        </div>
      </web-ui-layout>
    </div>
    <div class="flex flex-wrap items-center gap-3 text-sm text-(--wui-color-text-secondary)">
      <web-ui-button @click="overlay = !overlay">
        {{ overlay ? '关闭 sidebar-overlay' : '开启 sidebar-overlay' }}
      </web-ui-button>
      <span>sidebar-overlay：{{ overlay ? 'true' : 'false' }} · 宽度：{{ collapsed ? '60px' : width }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const overlay = ref(true)
const collapsed = ref(false)
const width = ref('220px')
const open = ref(false)
</script>
```

### 移动端 drawer

设置 `mobile` 将 sidebar 切换为受控 drawer，并自定义移动端 toggle 的偏移量。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  return (
    <div className="h-[240px] w-full overflow-hidden rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:240px]">
      <web-ui-layout
        mobile
        style={{ '--wui-layout-mobile-toggle-left': '24px', '--wui-layout-mobile-toggle-top': '16px' }}
        sidebarOpen={open}
        onsidebar-open-change={event => setOpen(event.detail.open)}
      >
        <div slot="sidebar">导航</div>
        <div className="p-4 text-sm">内容</div>
      </web-ui-layout>
    </div>
  )
}
```

```vue
<template>
  <div
    class="h-[240px] w-full overflow-hidden rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:240px]"
  >
    <web-ui-layout
      :mobile="true"
      style="--wui-layout-mobile-toggle-left: 24px; --wui-layout-mobile-toggle-top: 16px"
      :sidebarOpen="open"
      @sidebar-open-change="open = $event.detail.open"
    >
      <div slot="sidebar">导航</div>
      <div class="p-4 text-sm">内容</div>
    </web-ui-layout>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
const open = ref(false)
</script>
```

## API

### 属性

| 名称                       | 说明                                                                                                                                                               | 类型               | 默认值    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ | --------- |
| `no-sidebar`               | 不渲染任何侧边栏结构：桌面端 aside、收起按钮与宽度调整 handle，移动端头部开关与抽屉；`sidebar` 插槽内容随之不渲染。                                                | `boolean`          | `false`   |
| `sidebar-overlay`          | 桌面端让侧边栏悬浮于全幅内容列之上，并自动将 `header` 与 `footer` 向右偏移当前侧边栏宽度。在 `mobile` 或 `no-sidebar` 下不生效。                                   | `boolean`          | `false`   |
| `sidebar-collapsible`      | 渲染桌面端收起 / 展开按钮。未声明时不渲染按钮，也不会因点击产生 `sidebar-collapsed-change` 请求；桌面宽度仍由 `sidebar-collapsed` 控制，移动端抽屉的开关不受影响。 | `boolean`          | `false`   |
| `sidebar-collapsed`        | 桌面端侧边栏的受控收起状态；只收窄桌面端，不影响移动端抽屉。                                                                                                       | `boolean`          | `false`   |
| `sidebar-open`             | 移动端侧边栏抽屉受控打开状态。                                                                                                                                     | `boolean`          | `false`   |
| `mobile-header-full-width` | 移动端头部插槽占满整行，侧栏按钮悬浮其上；消费方负责给首行按钮留出空间。                                                                                           | `boolean`          | `false`   |
| `header-glow`              | 在头部插槽内容背后显示装饰性晕染；静止在顶部时默认保持透明，正文滚入 `header` 下方后平滑渐显（设置 `--wui-glow-opacity: 1` 可固定常显）。                          | `boolean`          | `false`   |
| `ariaLabels`               | 内置无障碍名（侧栏折叠/展开、调宽、打开导航菜单、主导航）的成组覆盖（property）；未提供的键使用内置英文文案，`no-sidebar` 下侧栏相关的键不参与渲染。               | `LayoutAriaLabels` | —         |
| `mobile`                   | 是否使用移动端布局，由调用方控制。                                                                                                                                 | `boolean`          | `false`   |
| `sidebar-width`            | 桌面端和移动端展开时的侧边栏宽度。                                                                                                                                 | `string`           | `'240px'` |
| `collapsed-width`          | 桌面端收起时的侧边栏宽度。                                                                                                                                         | `string`           | `'60px'`  |
| `sidebar-resizable`        | 启用桌面端侧边栏右边缘拖拽调整宽度。                                                                                                                               | `boolean`          | `false`   |
| `sidebar-min-width`        | 拖拽调整的下限（px）；默认为 `collapsed-width`。                                                                                                                   | `string`           | —         |
| `sidebar-max-width`        | 拖拽调整的上限（px）；限制在视口一半以内，内置上限优先。                                                                                                           | `string`           | —         |

### 事件

| 名称                       | 说明                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `sidebar-collapsed-change` | 请求更新桌面端收起状态；`detail.collapsed` 是请求值，调用方须回写到 `sidebar-collapsed`。 |
| `sidebar-open-change`      | 请求更新移动端抽屉打开状态；`detail.open` 是请求值。                                      |
| `sidebar-width-change`     | 拖拽释放或键盘调宽后请求更新宽度；`detail.width` 是最终像素宽度。                         |

### Slot

| 名称      | 说明                                                                                    |
| --------- | --------------------------------------------------------------------------------------- |
| `banner`  | 位于布局主体上方的可选全宽横幅。                                                        |
| `header`  | 内容区的吸顶头部。                                                                      |
| `sidebar` | 侧边栏卡片内容；桌面端的固定区域与滚动容器由调用方自行定义；`no-sidebar` 置位时不渲染。 |
| `default` | 主内容区。                                                                              |
| `tabbar`  | 底部标签栏。                                                                            |

### CSS 自定义属性

| 名称                                   | 说明                                                                    | 默认值                   |
| -------------------------------------- | ----------------------------------------------------------------------- | ------------------------ |
| `--wui-layout-viewport-height`         | layout 使用的可用视口高度；嵌入限高容器时设为容器高度                   | `100vh` / `100dvh`       |
| `--wui-layout-sticky-top`              | sticky 侧边栏与头部的顶部偏移；上方存在固定自定义标题栏时设为标题栏高度 | `0`                      |
| `--wui-layout-sidebar-content-padding` | 移动端侧边栏抽屉内容的内边距                                            | `20px`                   |
| `--wui-layout-sidebar-radius`          | 侧边栏卡片圆角（桌面端和移动端共用）                                    | `24px`                   |
| `--wui-layout-sidebar-padding-top`     | 侧边栏卡片上方间距（桌面及移动端）                                      | `--wui-space-2`（`8px`） |
| `--wui-layout-sidebar-padding-left`    | 侧边栏卡片左侧间距（桌面及移动端）                                      | `--wui-space-2`（`8px`） |
| `--wui-layout-sidebar-padding-bottom`  | 侧边栏卡片下方间距（桌面及移动端）                                      | `--wui-space-2`（`8px`） |
| `--wui-layout-mobile-toggle-top`       | 移动端头部开关的上边距                                                  | `8px`                    |
| `--wui-layout-mobile-toggle-right`     | 移动端头部开关的右边距                                                  | `0`                      |
| `--wui-layout-mobile-toggle-bottom`    | 移动端头部开关的下边距                                                  | `0`                      |
| `--wui-layout-mobile-toggle-left`      | 移动端头部开关的左缩进                                                  | `8px`                    |
| `--wui-layout-sidebar-toggle-width`    | 桌面端侧边栏收起按钮的宽度，下限为 `--wui-control-size`（36px）         | `36px`                   |

### 只读 CSS 自定义属性

| 名称                         | 说明                                                                                                                                                                                                           |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--wui-layout-sidebar-inset` | 桌面端 `sidebar-overlay` 生效时由组件维护的侧边栏水平侵入宽度（`min(50vw, <当前侧栏宽>)`），供子树继承用于避让或视觉居中。未开启 `sidebar-overlay`、处于 `mobile` 或 `no-sidebar` 时恒为 `0px`。请勿手动覆写。 |

## FAQ

### 如何将 layout 嵌入限高容器？

`web-ui-layout` 默认铺满视口。装进限高容器时，把 `--wui-layout-viewport-height` 设为容器高度，页面最小高度和桌面端 sticky sidebar 都会限制在该容器内。

### mobile 模式与 sidebar-collapsed 如何配合？

`mobile` 由调用方控制并反射为同名 attribute（`web-ui-layout[mobile]`）。`mobile` 为 `true` 时，sidebar 切换为支持拖拽关闭与 `page-shift` 的 `web-ui-drawer`（宽度跟随 `sidebar-width`，圆角跟随 `--wui-layout-sidebar-radius`），移动端 toggle 通过 `sidebar-open-change` 请求打开，需要调用方回写 `sidebar-open`。由于 `sidebar-collapsed` 只收窄桌面端 sidebar，而两条分支共用同一份 `sidebar` 插槽，若内容密度需随收起状态变化，请用 `collapsed && !layout.mobile`（或 `web-ui-layout[mobile]`）收窄条件，避免收起样式泄漏到 drawer 中。

### 设置 no-sidebar 后会发生什么？

桌面端不渲染 aside、收起按钮与调宽 handle，移动端不渲染头部 toggle 与 drawer。`sidebar` 插槽不渲染（调用方节点仍保留在 light DOM 中），进行中的拖拽会被终止，且 `sidebar-*` 属性、事件、侧栏相关 `ariaLabels` 键与 CSS 自定义属性均不产生可见效果，撤下 `no-sidebar` 后恢复。

### 拖拽与键盘调整 sidebar 宽度有什么规则？

启用 `sidebar-resizable` 后，桌面端 sidebar 右缘出现调宽 handle（收起状态或 `mobile` 模式下隐藏），支持鼠标、触摸和触控笔拖拽并实时更新宽度，释放时派发 `sidebar-width-change`（`pointercancel` 会恢复属性宽度且不派发事件）。键盘聚焦后，←/→ 以 `16px` 步进（Shift 加速至 `64px`），Home/End 跳至上下限，并立即派发 `sidebar-width-change`。`sidebar-min-width` / `sidebar-max-width` 为 `px` 字面量，上限始终受视口一半宽度限制。

### 如何只让桌面端 sidebar 的一部分滚动？

`web-ui-layout` 只约束 sidebar 卡片的可用空间，不创建滚动容器。将 `sidebar` 插槽根节点设为 `height: 100%; min-height: 0` 的 flex column，再给需要滚动的子区域设置 `overflow-y: auto` 即可：

```html
<div slot="sidebar" class="sidebar-root">
  <div class="sidebar-title">组件列表</div>
  <nav class="sidebar-nav">...</nav>
</div>
```

```css
.sidebar-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.sidebar-title {
  flex-shrink: 0;
}

.sidebar-nav {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
```

### 开启 sidebar-overlay 时如何让内容避开悬浮 sidebar？

桌面端开启 `sidebar-overlay`（且 `mobile` 与 `no-sidebar` 均为 `false`）时，sidebar 卡片外围留白保持 `pointer-events: none` 点击穿透，`header` 与 `footer` 自动向右偏移 `--wui-layout-sidebar-inset`。内容区可在 CSS 中直接继承 `--wui-layout-sidebar-inset` 来避让控件或保持视觉居中；未开启 `sidebar-overlay` 或处于 `mobile` / `no-sidebar` 模式时该变量恒为 `0px`。

### 如何自定义 header-glow？

`header-glow` 使用 `@greypan/web-ui/classes.css` 中共享的 `.wui-glow` 与 `.wui-glow-bottom` 类，在 `header` 插槽与移动端 toggle 背后渲染不拦截指针事件的背景晕染。默认在顶部静止时透明，随正文滚入 `header` 下方平滑渐显；在 `web-ui-layout` 或祖先上设置 `--wui-glow-opacity: 1` 可使其在顶部常驻。还可覆盖 `--wui-glow-color`、`--wui-glow-overhang`（默认 `44px`）、`--wui-glow-fade`（默认 `88px`）、`--wui-glow-blur`、`--wui-glow-inset`、`--wui-glow-direction`、`--wui-glow-gradient`（设为 `none` 仅保留模糊）与 `--wui-glow-gradient-direction`。

### 布局各层的堆叠顺序和 sidebar 背景 token 是什么？

布局层级从低到高为：Header（`100`，`--wui-layer-header`）< Auxiliary（`200`，`--wui-layer-auxiliary`）< Banner（`300`，`--wui-layer-banner`）< Tabbar（`400`，`--wui-layer-tabbar`）< Sidebar（`500`，`--wui-layer-sidebar`）。sidebar 卡片表面使用 `--wui-color-surface-sidebar`，与 dialog、drawer、toast 共用的 `--wui-color-surface-overlay` 相互独立。
