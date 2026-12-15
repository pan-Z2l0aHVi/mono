# Layout

[English](./layout.md) | 简体中文

响应式页面布局：可选全宽横幅、桌面端可折叠侧边栏，应用将 `mobile` 设为 `true` 时使用抽屉。设置 `no-sidebar` 可去掉整块侧边栏，只保留内容布局；设置 `sidebar-overlay` 可让桌面端侧边栏悬浮在全幅内容（如地图、画布、媒体视图）之上，并自动偏移 `header` 与 `footer`。页面本身滚动；横幅滚出后，桌面端侧边栏和头部固定在视口内。

## 示例

### 基础用法

五个插槽各占一区。`banner` 在主体上方全宽，`header` 是内容区的吸顶头部，`sidebar` 是侧边栏卡片内容，默认插槽是主内容区，`tabbar` 是底部栏。

`header-glow` 在头部插槽内容背后加一层装饰性晕染，它属于背景层，插槽内容始终在它上方。

layout 是应用外壳级的整屏布局，默认铺满视口；装进限高容器时，把 `--wui-layout-viewport-height` 设为容器高度，页面最小高度和桌面端侧边栏都限制在这个容器内。

移动端开关只派发 `sidebar-open-change` 请求，打开抽屉需要调用方把值回写 `sidebar-open`。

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

`no-sidebar` 把侧边栏结构整块从布局里去掉：桌面端没有侧栏区域与收起按钮，窄视口也没有头部开关与抽屉，只留下 `banner` / `header` / 默认内容 / `tabbar` 四个分区。

`sidebar` 插槽随之不渲染，但调用方节点仍留在 light DOM；撤下属性即恢复原布局。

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

`sidebar-collapsed` 是桌面端侧边栏的受控收起状态。它只把桌面端 aside 收窄到 `collapsed-width`，不影响移动端抽屉。

只有声明 `sidebar-collapsible` 后 layout 才渲染桌面端收起 / 展开按钮，调用方再把 `sidebar-collapsed-change` 的请求值回写。

两条分支渲染的是同一份 `sidebar` 插槽内容。如果内容密度要跟随收起状态变化，调用方必须按 `mobile` 收窄这个条件（例如 `collapsed && !layout.mobile`，或 CSS 的 `web-ui-layout[mobile]`），否则收起状态会同样出现在抽屉中。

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

开启 `sidebar-resizable` 后，桌面端侧边栏右缘出现宽度调整 handle（收起状态下隐藏），拖拽实时改宽。键盘聚焦后可用 ←/→ 以 16px 步进（Shift 加速到 64px），Home/End 跳到上下限。

handle 支持鼠标、触摸和触控笔；移动端布局使用抽屉，不显示调宽 handle。

拖拽释放或键盘按键调宽时派发 `sidebar-width-change`，携带最终像素宽度；调用方回写后宽度由 `sidebar-width` 受控接管。

`sidebar-min-width` / `sidebar-max-width` 是 px 字面量，上限还受一半视口限制，内置上限优先于配置值。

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

开启 `sidebar-overlay` 后，桌面端侧边栏悬浮于全幅内容列之上，不再切分独立侧栏轨道，消除侧边栏外边距与内容背景之间的视觉割裂。侧边栏外围留白保持点击穿透（`pointer-events: none`），同时 `header` 与 `footer` 自动按当前侧边栏宽度向右避让。

组件会在宿主上维护只读 CSS 变量 `--wui-layout-sidebar-inset`，供内容子树继承以做视觉居中或控件避让。在 `mobile` 或 `no-sidebar` 模式下，`sidebar-overlay` 不生效且 `--wui-layout-sidebar-inset` 恒为 `0px`。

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

`mobile` 由应用控制。设置为 `true` 时侧边栏使用 drawer，应用可按视口或自己的布局策略决定该值。示例装进限高容器，只展示移动端开关与内容区，避免整屏占用。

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
| `header-glow`              | 在头部插槽内容背后显示装饰性晕染。                                                                                                                                 | `boolean`          | `false`   |
| `header-glow-on-scroll`    | 仅在正文内容滚入 `header` 下方时渐显 `header-glow`（静止在顶部时保持透明，避免首行内容发白遮挡）；需与 `header-glow` 同时开启才生效。                              | `boolean`          | `false`   |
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

### 移动端状态

`mobile` 由调用方传入，反射为同名 attribute；CSS 可通过 `web-ui-layout[mobile]` 选择移动端布局。

### 收起只作用于桌面端

`sidebar-collapsed` 只收窄桌面端侧边栏，布局不会对移动端抽屉应用收起后的尺寸。

两条分支承载的是同一份 `sidebar` 插槽内容。如果侧边栏内容密度跟着该属性变化，调用方必须按 `mobile` 收窄这个条件（例如 `collapsed && !layout.mobile`，或 CSS 的 `web-ui-layout[mobile]`），否则桌面端的收起状态会同样出现在抽屉中。

### 无侧边栏布局

`no-sidebar` 置位后，桌面端不渲染 aside、收起按钮与宽度调整 handle，移动端不渲染头部开关与抽屉；`banner`、`header`、默认内容与 `tabbar` 的分区与滚动行为不变，内容列直接占满整行。

`sidebar` 插槽没有渲染出口，但调用方节点仍留在 light DOM。该模式下 `sidebar-collapsed`、`sidebar-open`、`sidebar-width` 等属性与 `sidebar-*` 事件都不产生可见效果。侧边栏相关的 `ariaLabels` key 与 CSS Custom Properties 也不产生可见效果。

`mobile` 仍由调用方控制。切换进该模式时，进行中的拖拽手势与未提交的宽度调整会被终止，撤下属性后回到 `sidebar-*` 属性管辖的布局。

### 侧边栏调整宽度

启用 `sidebar-resizable` 后，桌面端侧边栏右边缘会出现宽度调整 handle（收起状态下隐藏）；悬停、键盘聚焦或拖拽时显示 3px 宽的强调色垂直线和 `col-resize` 光标。

- 拖拽时实时更新宽度（禁止过渡动画，限制在 `[min, max]` 和视口范围内）。
- 释放时触发 `sidebar-width-change` 事件并携带最终像素宽度，调用方回写后宽度重新由 `sidebar-width` 属性接管。`pointercancel` 会恢复属性控制的宽度，且不触发事件。
- 键盘操作（WAI-ARIA splitter 模式）：聚焦后用 ←/→ 以 16px 步进调整（Shift 加速到 64px），Home/End 跳到 min/max，每次有效按键立即以 `sidebar-width-change` 请求提交。键盘焦点只用那条垂直线标示，不画焦点环。
- 移动端抽屉始终通过其内置 `draggable` 抽屉支持拖拽关闭，并启用 `page-shift`。打开时整页朝抽屉的进场方向（向右）移动 `10vw`，拖拽期间页面不跟手，关闭后归位。

### 悬浮侧边栏行为

桌面端开启 `sidebar-overlay`（且 `mobile` 与 `no-sidebar` 均为 `false`）时，侧边栏脱离常规分栏流并悬浮于布局主体左侧，默认内容插槽铺满整行并延伸至侧边栏下方。

- 侧边栏卡片外围的留白间隙保持 `pointer-events: none`，鼠标点击与画布拖拽可直接穿透到底层内容；侧边栏卡片本身与调宽 handle 保持正常交互。
- `header` 与 `footer` 自动应用 `margin-left: var(--wui-layout-sidebar-inset)`，使头部控件与 `header-glow` 对齐在未被侧边栏遮挡的区域内。
- 拖拽调宽与切换 `sidebar-overlay` 模式期间会临时关闭过渡动画，避免位置跳动或双重缓动。
- 内容区可在 CSS 中直接继承 `--wui-layout-sidebar-inset`，使空状态、浮层或视觉中心避开悬浮侧边栏。

### 行为说明

`web-ui-layout` 只约束侧边栏卡片的可用空间并管理桌面端的收起 / 展开按钮，不创建桌面端侧边栏的滚动容器。

若仅让桌面端侧边栏的一部分滚动，请将 `sidebar` 插槽根节点设为 `height: 100%; min-height: 0` 的 flex column，再将 `overflow-y: auto` 设置到目标子元素。

这样调用方可以自行固定头部和底部，无需额外的公共插槽：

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

当 `mobile` 为 `true` 时，侧边栏会切换为使用内置玻璃主体、可滚动内容和拖拽区的 `web-ui-drawer`。

移动端抽屉的宽度跟随 `sidebar-width`，圆角跟随 `--wui-layout-sidebar-radius`。

移动端开关以玻璃变体位于头部行内。四个方向各有一个偏移 token，左、上默认 `8px`，右、下默认 `0`；用它们把开关与调用方自身的头部内边距对齐。

`header-glow` 会在头部插槽内容和移动端开关的背后添加 `pointer-events: none` 的装饰性晕染。它属于头部背景层，不在前景层，因此插槽内容始终位于其上方。

晕染来自共享的 `.wui-glow` 与 `.wui-glow-bottom` 样式（`@greypan/web-ui/classes.css`），同一套工具类也能直接用在任意容器上：单独使用 `.wui-glow` 时从中心向四周径向扩散，搭配 `.wui-glow-bottom` / `.wui-glow-top` / `.wui-glow-left` / `.wui-glow-right` 时沿对应方向单边外探扩散。

晕染采用纯 CSS 双段渐进羽化：主模糊层（默认 `8px`）在抵达外缘前提前归零，外缘由多段缓动色罩与 `0.35×` 轻模糊过渡层平滑接管至全透明，从 `--wui-color-page` 自然过渡到正文且无分割痕。

`web-ui-layout` 的 `header-glow` 使用 `.wui-glow-bottom`（默认 `to bottom`）；要改颜色，在 `web-ui-layout`、theme 或其上层任意位置覆盖 `--wui-glow-color` 即可，浅色/暗色模式自动跟随。

`header-glow` 默认向下探出 `44px`（`--wui-glow-overhang`），模糊按 `88px`（`--wui-glow-fade`）绝对长度衰减（通用 `.wui-glow` 默认分别为 `28px` 与 `56px`），头部更高时底缘强度不变，且可在祖先或宿主上覆盖且不会向插槽内容泄漏。

横向不越出头部盒，纵向尾巴自然融合头部下方 `44px` 内的内容。

可通过 `--wui-glow-overhang`、`--wui-glow-fade`、`--wui-glow-blur`、`--wui-glow-inset`、`--wui-glow-direction`、`--wui-glow-gradient`、`--wui-glow-gradient-direction` 与 `--wui-glow-opacity` 调整；设为 `--wui-glow-gradient: none` 只保留模糊。

同时开启 `header-glow` 与 `header-glow-on-scroll` 时，晕染在静止顶部保持透明（`opacity: 0`），当正文内容随滚动进入 `header` 下方（前 `16px` 重叠区间）时平滑升至 `1`，既避免首行内容发白遮挡，又保持头部与正文的紧凑间距。

完整 token 表见包根 README 的 Classes 小节。

布局层级顺序为头部（`100`，`--wui-layer-header`）< 辅助控件（`200`，`--wui-layer-auxiliary`）< 横幅（`300`，`--wui-layer-banner`）< 标签栏（`400`，`--wui-layer-tabbar`）< 侧边栏（`500`，`--wui-layer-sidebar`）。

侧边栏卡片表面使用 `--wui-color-surface-sidebar`：浅色保持半透明中性分层，深色比 `--wui-color-page` 浅一级，与 `--wui-color-surface` 相同。

它与 dialog、抽屉、toast 共用的 `--wui-color-surface-overlay` 相互独立，侧边栏可以采用不同表面。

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
