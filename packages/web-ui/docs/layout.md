# Layout

English | [简体中文](./layout.CN.md)

Responsive app-shell page layout with an optional full-width banner, a collapsible, resizable, or floating desktop sidebar, and a mobile drawer.

## Samples

### Basic

Combines the `banner`, `header` (with `header-glow`), `sidebar`, default content, and `tabbar` slots inside a height-constrained container.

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
          Full-width banner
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
          <p className="m-0 text-sm">
            The body scrolls with the inner scrollbar, while the header and tabbar stick to the top and bottom edges of
            the container.
          </p>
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
        Full-width banner
      </div>
      <div slot="header" class="flex items-center px-4 py-2 text-sm font-medium">Header</div>
      <nav slot="sidebar" class="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
        <span class="rounded-md p-2 text-sm">Overview</span>
        <span class="rounded-md p-2 text-sm">Components</span>
        <span class="rounded-md p-2 text-sm">Theme</span>
      </nav>
      <div class="p-4">
        <p class="m-0 text-sm">
          The body scrolls with the inner scrollbar, while the header and tabbar stick to the top and bottom edges of
          the container.
        </p>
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

### No sidebar

Set `no-sidebar` to omit the sidebar, toggles, and mobile drawer so the content column spans the full width.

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
          <p className="m-0 text-sm">
            With no-sidebar there is no aside, Toggle, or Drawer, so the content column fills the row.
          </p>
          <div className="mt-3 h-[420px] rounded-md bg-(--wui-color-surface-control)" />
        </div>
        <div slot="tabbar" className="flex justify-center p-2">
          <web-ui-segmented
            aria-label="Bottom navigation"
            value={tab}
            onInput={event => setTab(event.currentTarget.value)}
          >
            <web-ui-segmented-trigger value="home" aria-label="Home">
              <web-ui-icon icon={lucideHouse} />
            </web-ui-segmented-trigger>
            <web-ui-segmented-trigger value="orders" aria-label="Orders">
              <web-ui-icon icon={lucideFileText} />
            </web-ui-segmented-trigger>
            <web-ui-segmented-trigger value="cart" aria-label="Cart">
              <web-ui-icon icon={lucideShoppingCart} />
            </web-ui-segmented-trigger>
            <web-ui-segmented-trigger value="account" aria-label="Account">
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
        <p class="m-0 text-sm">
          With no-sidebar there is no aside, Toggle, or Drawer, so the content column fills the row.
        </p>
        <div class="mt-3 h-[420px] rounded-md bg-(--wui-color-surface-control)" />
      </div>
      <div slot="tabbar" class="flex justify-center p-2">
        <web-ui-segmented aria-label="Bottom navigation" :value="tab" @input="tab = $event.currentTarget.value">
          <web-ui-segmented-trigger value="home" aria-label="Home"
            ><web-ui-icon :icon="lucideHouse"
          /></web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="orders" aria-label="Orders"
            ><web-ui-icon :icon="lucideFileText"
          /></web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="cart" aria-label="Cart"
            ><web-ui-icon :icon="lucideShoppingCart"
          /></web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="account" aria-label="Account"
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

### Collapsible sidebar

Enable `sidebar-collapsible` and control `sidebar-collapsed` via `sidebar-collapsed-change` to collapse the desktop sidebar.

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
            <p className="m-0 text-sm">
              Click the Toggle at the bottom of the sidebar to collapse / expand; layout only narrows the desktop aside
              to 60px.
            </p>
          </div>
        </web-ui-layout>
      </div>
      <p className="text-sm text-(--wui-color-text-secondary)">sidebar-collapsed: {collapsed ? 'true' : 'false'}</p>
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
          <p class="m-0 text-sm">
            Click the Toggle at the bottom of the sidebar to collapse / expand; layout only narrows the desktop aside to
            60px.
          </p>
        </div>
      </web-ui-layout>
    </div>
    <p class="text-sm text-(--wui-color-text-secondary)">sidebar-collapsed: {{ collapsed ? 'true' : 'false' }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const collapsed = ref(false)
const open = ref(false)
</script>
```

### Resize by dragging

Enable `sidebar-resizable` with `sidebar-min-width` and `sidebar-max-width` to resize the desktop sidebar by dragging or keyboard.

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
              Drag the handle on the right edge of the desktop sidebar to resize; after focusing, use ←/→ to step (Shift
              accelerates) or Home/End to jump to the bounds.
            </p>
          </div>
        </web-ui-layout>
      </div>
      <p className="text-sm text-(--wui-color-text-secondary)">sidebar-width: {width}</p>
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
            Drag the handle on the right edge of the desktop sidebar to resize; after focusing, use ←/→ to step (Shift
            accelerates) or Home/End to jump to the bounds.
          </p>
        </div>
      </web-ui-layout>
    </div>
    <p class="text-sm text-(--wui-color-text-secondary)">sidebar-width: {{ width }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const width = ref('240px')
const open = ref(false)
</script>
```

### Floating sidebar

Enable `sidebar-overlay` to float the desktop sidebar over full-bleed content while offsetting `header` and `footer` via `--wui-layout-sidebar-inset`.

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
            <span>Header (auto-offset)</span>
            <span className="text-xs text-(--wui-color-text-secondary)">
              {overlay ? 'sidebar-overlay' : 'standard'}
            </span>
          </div>
          <nav slot="sidebar" className="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
            <span className="truncate rounded-md p-2 text-sm">Canvas</span>
            <span className="truncate rounded-md p-2 text-sm">Layers</span>
            <span className="truncate rounded-md p-2 text-sm">Nodes</span>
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
              <p className="m-0 text-sm font-medium">Full-bleed canvas</p>
              <p className="mt-1 mb-0 text-xs text-(--wui-color-text-secondary)">
                The background extends behind the floating sidebar, while this card centers in the unobstructed area via{' '}
                <code>--wui-layout-sidebar-inset</code>.
              </p>
            </div>
          </div>
        </web-ui-layout>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm text-(--wui-color-text-secondary)">
        <web-ui-button onClick={() => setOverlay(prev => !prev)}>
          {overlay ? 'Disable sidebar-overlay' : 'Enable sidebar-overlay'}
        </web-ui-button>
        <span>
          sidebar-overlay: {overlay ? 'true' : 'false'} · width: {collapsed ? '60px' : width}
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
          <span>Header (auto-offset)</span>
          <span class="text-xs text-(--wui-color-text-secondary)">{{ overlay ? 'sidebar-overlay' : 'standard' }}</span>
        </div>
        <nav slot="sidebar" class="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
          <span class="truncate rounded-md p-2 text-sm">Canvas</span>
          <span class="truncate rounded-md p-2 text-sm">Layers</span>
          <span class="truncate rounded-md p-2 text-sm">Nodes</span>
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
            <p class="m-0 text-sm font-medium">Full-bleed canvas</p>
            <p class="mt-1 mb-0 text-xs text-(--wui-color-text-secondary)">
              The background extends behind the floating sidebar, while this card centers in the unobstructed area via
              <code>--wui-layout-sidebar-inset</code>.
            </p>
          </div>
        </div>
      </web-ui-layout>
    </div>
    <div class="flex flex-wrap items-center gap-3 text-sm text-(--wui-color-text-secondary)">
      <web-ui-button @click="overlay = !overlay">
        {{ overlay ? 'Disable sidebar-overlay' : 'Enable sidebar-overlay' }}
      </web-ui-button>
      <span>sidebar-overlay: {{ overlay ? 'true' : 'false' }} · width: {{ collapsed ? '60px' : width }}</span>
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

### Mobile drawer

Set `mobile` to switch the sidebar into a controlled drawer with customizable toggle offsets.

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
        <div slot="sidebar">Navigation</div>
        <div className="p-4 text-sm">Content</div>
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
      <div slot="sidebar">Navigation</div>
      <div class="p-4 text-sm">Content</div>
    </web-ui-layout>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
const open = ref(false)
</script>
```

## API

### Props

| Name                       | Description                                                                                                                                                                                                                                                | Type               | Default   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | --------- |
| `no-sidebar`               | Renders no sidebar structure: desktop aside, collapse toggle and resize handle, mobile header toggle and drawer; the `sidebar` slot is not rendered.                                                                                                       | `boolean`          | `false`   |
| `sidebar-overlay`          | Floats the desktop sidebar above the full-bleed content column while automatically offsetting `header` and `footer` by the active sidebar width. Has no effect when `mobile` or `no-sidebar` is set.                                                       | `boolean`          | `false`   |
| `sidebar-collapsible`      | Renders the desktop collapse / expand toggle. Without it no Toggle is rendered and no `sidebar-collapsed-change` request is produced by clicking; the desktop width is still driven by `sidebar-collapsed`, and the mobile drawer Toggle is unaffected.    | `boolean`          | `false`   |
| `sidebar-collapsed`        | Controlled collapsed state of the desktop sidebar; it only narrows the desktop side and does not affect the mobile Drawer.                                                                                                                                 | `boolean`          | `false`   |
| `sidebar-open`             | Controlled open state of the mobile sidebar Drawer.                                                                                                                                                                                                        | `boolean`          | `false`   |
| `mobile-header-full-width` | Makes the mobile header slot full width and overlays the sidebar toggle; the consumer reserves space for it.                                                                                                                                               | `boolean`          | `false`   |
| `header-glow`              | Shows a decorative glow behind the header slot content; stays transparent at rest and fades in as content scrolls underneath `header` (set `--wui-glow-opacity: 1` to keep it visible at rest).                                                            | `boolean`          | `false`   |
| `ariaLabels`               | Grouped overrides for the built-in accessible names (sidebar collapse/expand, resize, open navigation menu, main navigation) (property); keys without a value use the built-in English copy, and sidebar-related keys are not rendered under `no-sidebar`. | `LayoutAriaLabels` | -         |
| `mobile`                   | Whether to use the mobile layout, controlled by the caller.                                                                                                                                                                                                | `boolean`          | `false`   |
| `sidebar-width`            | Sidebar width when expanded on desktop and mobile.                                                                                                                                                                                                         | `string`           | `'240px'` |
| `collapsed-width`          | Sidebar width when collapsed on desktop.                                                                                                                                                                                                                   | `string`           | `'60px'`  |
| `sidebar-resizable`        | Enables drag resizing on the right edge of the desktop sidebar.                                                                                                                                                                                            | `boolean`          | `false`   |
| `sidebar-min-width`        | Lower bound (px) for drag resizing; defaults to `collapsed-width`.                                                                                                                                                                                         | `string`           | -         |
| `sidebar-max-width`        | Upper bound (px) for drag resizing; limited to half the viewport, with the built-in limit taking precedence.                                                                                                                                               | `string`           | -         |

### Events

| Name                       | Description                                                                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sidebar-collapsed-change` | Requests an update of the desktop collapse state; `detail.collapsed` is the requested value, and your app must write it back to `sidebar-collapsed`. |
| `sidebar-open-change`      | Requests an update of the mobile Drawer open state; `detail.open` is the requested value.                                                            |
| `sidebar-width-change`     | Requests a width update after a drag release or keyboard resize step; `detail.width` is the target pixel width.                                      |

### Slots

| Name      | Description                                                                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `banner`  | Optional full-width banner above the layout body.                                                                                                       |
| `header`  | Sticky header of the content area.                                                                                                                      |
| `sidebar` | Sidebar card content; the fixed region and the scroll container inside the desktop side are defined by your app; not rendered when `no-sidebar` is set. |
| `default` | Main content area.                                                                                                                                      |
| `tabbar`  | Bottom tabbar.                                                                                                                                          |

### CSS Custom Properties

| Name                                   | Description                                                                                                  | Default                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------- |
| `--wui-layout-viewport-height`         | Available layout viewport height; set it to the container height when embedding layout in a fixed-height box | `100vh` / `100dvh`      |
| `--wui-layout-sticky-top`              | Top offset for sticky sidebar and header; set it to the titlebar height when a custom titlebar sits above    | `0`                     |
| `--wui-layout-sidebar-content-padding` | Mobile sidebar drawer content padding                                                                        | `20px`                  |
| `--wui-layout-sidebar-radius`          | Sidebar card radius (shared by desktop and mobile)                                                           | `24px`                  |
| `--wui-layout-sidebar-padding-top`     | Space above the sidebar card on desktop and mobile                                                           | `--wui-space-2` (`8px`) |
| `--wui-layout-sidebar-padding-left`    | Space to the left of the sidebar card on desktop and mobile                                                  | `--wui-space-2` (`8px`) |
| `--wui-layout-sidebar-padding-bottom`  | Space below the sidebar card on desktop and mobile                                                           | `--wui-space-2` (`8px`) |
| `--wui-layout-mobile-toggle-top`       | Top margin of the mobile header Toggle                                                                       | `8px`                   |
| `--wui-layout-mobile-toggle-right`     | Right margin of the mobile header Toggle                                                                     | `0`                     |
| `--wui-layout-mobile-toggle-bottom`    | Bottom margin of the mobile header Toggle                                                                    | `0`                     |
| `--wui-layout-mobile-toggle-left`      | Left inset of the mobile header Toggle                                                                       | `8px`                   |
| `--wui-layout-sidebar-toggle-width`    | Width of the desktop sidebar collapse toggle; the lower bound is `--wui-control-size` (36px)                 | `36px`                  |

### Read-only CSS Custom Properties

| Name                         | Description                                                                                                                                                                                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--wui-layout-sidebar-inset` | Horizontal intrusion width of the floating desktop sidebar (`min(50vw, <active width>)`), maintained by the component for subtree inheritance. Always `0px` when `sidebar-overlay` is off, `mobile` is `true`, or `no-sidebar` is set. Do not override manually. |

## FAQ

### How do I embed layout inside a fixed-height container?

`web-ui-layout` fills the viewport by default. Inside a height-constrained container, set `--wui-layout-viewport-height` to the container height so the minimum height and sticky desktop sidebar stay bounded to that container.

### How do mobile mode and sidebar-collapsed interact?

`mobile` is controlled by your app and reflected as an attribute (`web-ui-layout[mobile]`). When `mobile` is `true`, the sidebar renders as a draggable `web-ui-drawer` (with `page-shift`, width from `sidebar-width`, and radius from `--wui-layout-sidebar-radius`), and the mobile toggle requests opening via `sidebar-open-change`, which you must write back to `sidebar-open`. Because `sidebar-collapsed` only narrows the desktop sidebar while both modes share the same `sidebar` slot, narrow any collapsed-density styling with `collapsed && !layout.mobile` (or `web-ui-layout[mobile]`) so it does not leak into the drawer.

### What happens when no-sidebar is set?

Desktop renders no aside, collapse toggle, or resize handle, and mobile renders no header toggle or drawer. The `sidebar` slot is not rendered (though your light DOM nodes remain intact), any ongoing drag is cancelled, and `sidebar-*` attributes, events, `ariaLabels` keys, and CSS custom properties have no visible effect until `no-sidebar` is removed.

### How do pointer and keyboard resizing work?

With `sidebar-resizable`, the right-edge resize handle (hidden while collapsed or in `mobile` mode) supports mouse, touch, and pen dragging, updating width live and firing `sidebar-width-change` on release (`pointercancel` restores the attribute width without firing). When focused by keyboard, Left/Right step by `16px` (`64px` with Shift) and Home/End jump to the bounds, dispatching `sidebar-width-change` immediately. `sidebar-min-width` and `sidebar-max-width` accept `px` literals, and the upper bound is always capped at half the viewport width.

### How do I make only part of the desktop sidebar scroll?

`web-ui-layout` constrains the sidebar card space without creating a scrollport. Make the `sidebar` slot root a flex column with `height: 100%; min-height: 0` and set `overflow-y: auto` on the scrollable section:

```html
<div slot="sidebar" class="sidebar-root">
  <div class="sidebar-title">Components</div>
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

### How do I keep content clear of a floating sidebar?

With `sidebar-overlay` enabled on desktop (when `mobile` and `no-sidebar` are `false`), outer padding gaps around the sidebar card are click-through (`pointer-events: none`), while `header` and `footer` automatically shift right by `--wui-layout-sidebar-inset`. Read `--wui-layout-sidebar-inset` in your slotted content CSS to offset controls or center visuals in the unobstructed area; it resolves to `0px` when `sidebar-overlay` is off or in `mobile` / `no-sidebar` mode.

### How do I customize header-glow?

`header-glow` renders a non-interactive background glow behind the `header` slot and mobile toggle (using the shared `.wui-glow` and `.wui-glow-bottom` classes from `@greypan/web-ui/classes.css`). By default it starts transparent at the top and fades in as content scrolls underneath `header`; set `--wui-glow-opacity: 1` on `web-ui-layout` or an ancestor to keep it visible at rest. You can also override `--wui-glow-color`, `--wui-glow-overhang` (default `44px`), `--wui-glow-fade` (default `88px`), `--wui-glow-blur`, `--wui-glow-inset`, `--wui-glow-direction`, `--wui-glow-gradient` (`none` keeps blur only), and `--wui-glow-gradient-direction`.

### What are the layer stacking order and sidebar surface token?

Stacking order from bottom to top: Header (`100`, `--wui-layer-header`) < Auxiliary (`200`, `--wui-layer-auxiliary`) < Banner (`300`, `--wui-layer-banner`) < Tabbar (`400`, `--wui-layer-tabbar`) < Sidebar (`500`, `--wui-layer-sidebar`). The sidebar card surface uses `--wui-color-surface-sidebar`, independent of `--wui-color-surface-overlay` shared by dialog, drawer, and toast.
