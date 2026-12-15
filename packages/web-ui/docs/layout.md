# Layout

English | [简体中文](./layout.CN.md)

Responsive page layout with an optional full-width banner, a collapsible sidebar on desktop, and a drawer when the application sets `mobile` to `true`. Set `no-sidebar` to drop the entire sidebar and keep the content-only layout, or set `sidebar-overlay` to float the desktop sidebar over full-bleed content (such as maps, canvases, or media views) while automatically offsetting `header` and `footer`. The page itself scrolls; once the banner scrolls out, the desktop sidebar and header stay fixed within the viewport.

## Samples

### Basic

Five slots each take one region. `banner` spans the full width above the body, `header` is the sticky header of the content area, `sidebar` is the sidebar card content, the default slot is the main content area, and `tabbar` is the bottom bar.

`header-glow` adds a decorative glow behind the header slot content; it belongs to the background layer, so the slot content always sits above it.

layout is an app-shell-level full-screen layout that fills the viewport by default. Inside a height-constrained container, set `--wui-layout-viewport-height` to the container height so the page minimum height and the desktop sidebar are limited to this container.

The mobile Toggle only requests opening through `sidebar-open-change`; opening the Drawer requires your app to write that value back to `sidebar-open`.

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

`no-sidebar` removes the sidebar structure from the layout entirely: desktop has no aside or collapse toggle, and narrow viewports have no header toggle or drawer either, leaving only the `banner` / `header` / default content / `tabbar` regions.

The `sidebar` slot is not rendered, but your app nodes stay in the light DOM. Removing the attribute restores the normal sidebar layout.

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

`sidebar-collapsed` is the controlled collapsed state of the desktop sidebar. It only narrows the desktop aside to `collapsed-width` and does not affect the mobile Drawer.

The desktop Toggle is rendered only when `sidebar-collapsible` is set; your app then writes the requested value from `sidebar-collapsed-change` back.

Both branches render the same `sidebar` slot content. If the content density should follow the collapsed state, your app must narrow that condition by `mobile` (for example `collapsed && !layout.mobile`, or CSS `web-ui-layout[mobile]`), otherwise the collapsed state also appears in the Drawer.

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

With `sidebar-resizable` enabled, a resize handle appears on the right edge of the desktop sidebar (hidden in the collapsed state), and dragging changes the width in real time. After focusing it with the keyboard, ←/→ step by 16px (Shift accelerates to 64px), and Home/End jump to the lower/upper bound.

The handle supports mouse, touch, and pen input. In mobile layout the sidebar becomes a drawer and the resize handle is not shown.

Releasing a drag or stepping with the keyboard dispatches `sidebar-width-change` carrying the target pixel width. Once your app writes it back, the width stays controlled by `sidebar-width`.

`sidebar-min-width` / `sidebar-max-width` are px literals; the upper bound is also limited to half the viewport, and the built-in limit takes precedence over the configured value.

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

With `sidebar-overlay` enabled, the desktop sidebar floats over a full-bleed content column instead of reserving a separate side track, eliminating visual seams along the sidebar's outer padding. Outer padding gaps remain click-through (`pointer-events: none`), while `header` and `footer` automatically offset right by the active sidebar width.

The component exposes `--wui-layout-sidebar-inset` on the host so slotted content can inherit the active intrusion width (for example, to visually center an overlay or keep controls clear of the sidebar). In `mobile` or `no-sidebar` mode, `sidebar-overlay` has no effect and `--wui-layout-sidebar-inset` resolves to `0px`.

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

The application controls `mobile`. When it is `true`, the sidebar uses a drawer. The application can choose the value based on its viewport or its own layout policy. The sample is placed in a height-constrained container so it shows only the mobile toggle and content area instead of taking over the full screen.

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
| `header-glow`              | Shows a decorative glow behind the header slot content.                                                                                                                                                                                                    | `boolean`          | `false`   |
| `header-glow-on-scroll`    | Fades `header-glow` in as content scrolls underneath `header` (staying transparent at rest so top cards are not washed out); only takes effect when `header-glow` is also `true`.                                                                          | `boolean`          | `false`   |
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

### Mobile state

The caller supplies `mobile`, which is reflected as an attribute. CSS can select mobile layouts with `web-ui-layout[mobile]`.

### Collapse applies to the desktop only

`sidebar-collapsed` only narrows the desktop sidebar. The layout does not apply the collapsed size to the mobile Drawer.

Both branches carry the same `sidebar` slot content. If the sidebar content density follows that attribute, your app must narrow the condition by `mobile` (for example `collapsed && !layout.mobile`, or CSS `web-ui-layout[mobile]`), otherwise the desktop collapsed state also appears in the Drawer.

### Sidebar-less layout

With `no-sidebar` set, desktop renders no aside, collapse toggle, or resize handle, and mobile renders no header toggle or drawer; the `banner`, `header`, default content, and `tabbar` regions keep their layout and scrolling behavior, and the content column fills the row.

The `sidebar` slot has no render outlet, while your app nodes stay in the light DOM. In this mode `sidebar-collapsed`, `sidebar-open`, `sidebar-width`, and the other `sidebar-*` attributes and events have no visible effect. Sidebar-related `ariaLabels` keys and CSS custom properties have no visible effect either.

The caller continues to control `mobile`. Switching into this mode ends an ongoing drag gesture and any uncommitted width change. Removing the attribute returns to the layout governed by the `sidebar-*` attributes.

### Sidebar resizing

After enabling `sidebar-resizable`, a resize handle appears on the right edge of the desktop sidebar (hidden in the collapsed state). Hovering, keyboard-focusing or dragging shows a 3px-wide accent vertical line and a `col-resize` cursor.

- Dragging updates the width in real time (transitions are disabled, and the width is limited to `[min, max]` and to the viewport).
- On release it fires the `sidebar-width-change` event carrying the final pixel width. After your app writes it back, the width is taken over by the `sidebar-width` attribute again. `pointercancel` restores the attribute-controlled width and fires no event.
- Keyboard operation (WAI-ARIA splitter pattern): after focusing, use ←/→ to step by 16px (Shift accelerates to 64px) and Home/End to jump to min/max; each effective key press immediately dispatches `sidebar-width-change`. Keyboard focus is indicated only by the vertical line; no focus ring is drawn.
- The mobile Drawer always supports drag-to-close through its built-in `draggable` drawer, and enables `page-shift`. Opening it slides the page toward the Drawer's entry direction (to the right) by `10vw`, the page does not follow the drag, and closing restores it.

### Floating sidebar behavior

When `sidebar-overlay` is enabled on desktop (with `mobile` and `no-sidebar` both `false`), the sidebar leaves normal flow and floats over the left edge of the layout body, letting the default content slot span the full width behind it.

- Outer padding gaps around the sidebar card use `pointer-events: none` so clicks and drags pass through to the underlying content, while the sidebar card and resize handle remain interactive.
- `header` and `footer` automatically shift right with `margin-left: var(--wui-layout-sidebar-inset)` so controls and `header-glow` stay aligned to the unobstructed region.
- Transitions on the sidebar and `header` / `footer` offsets are suppressed during drag-resizing and when toggling `sidebar-overlay`, preventing jitter or double animation.
- Slotted content can read `--wui-layout-sidebar-inset` directly in CSS to keep overlays, empty states, or visual centers clear of the floating sidebar.

### Behavior

`web-ui-layout` only constrains the space available to the sidebar card and manages the desktop Toggle; it does not create a scrollport for the desktop sidebar.

To scroll only part of the desktop sidebar, make the `sidebar` slot root a flex column with `height: 100%; min-height: 0`, then set `overflow-y: auto` on the target child.

That lets your app fix a header and footer itself without extra public slots:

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

When `mobile` is `true`, the sidebar switches to a `web-ui-drawer` with the built-in glass body, scrollable content, and drag zone.

The mobile Drawer's width follows `sidebar-width`, and its radius follows `--wui-layout-sidebar-radius`.

The mobile Toggle sits inline in the header row as the glass variant. Each side has its own offset token — top and left default to `8px`, right and bottom to `0` — so the Toggle can line up with your app's own header padding.

`header-glow` adds a decorative glow with `pointer-events: none` behind the header slot content and the mobile Toggle. It belongs to the header background rather than the foreground layer, so the slot content always sits above it.

The glow comes from the shared `.wui-glow` and `.wui-glow-bottom` classes (`@greypan/web-ui/classes.css`), so the same utility classes work on any container — use `.wui-glow` alone for radial center-outward diffusion, or pair it with `.wui-glow-bottom`, `.wui-glow-top`, `.wui-glow-left`, or `.wui-glow-right` for directional edge glow.

The glow uses pure-CSS dual-stage progressive feathering: the primary `backdrop-filter` blur (`8px` by default) fades to zero before reaching the outer edge, while a multi-stop eased color scrim paired with a `0.35×` outer blur feather transitions smoothly from `--wui-color-page` to fully transparent with no visible cutoff line.

In `web-ui-layout`, `header-glow` uses `.wui-glow-bottom` (`to bottom`); to change the color, override `--wui-glow-color` on `web-ui-layout`, the theme, or any ancestor, and light/dark mode follows automatically.

`header-glow` defaults to extending `44px` downward (`--wui-glow-overhang`) with an `88px` absolute blur fade (`--wui-glow-fade`) (shared `.wui-glow` defaults are `28px` and `56px`), keeping the bottom-edge strength consistent on taller headers while remaining overridable from any ancestor or host without leaking to slotted content.

It never extends horizontally beyond the header box, while the vertical tail blends content within `44px` below the header.

It can be tuned through `--wui-glow-overhang`, `--wui-glow-fade`, `--wui-glow-blur`, `--wui-glow-inset`, `--wui-glow-direction`, `--wui-glow-gradient`, `--wui-glow-gradient-direction`, and `--wui-glow-opacity`; setting `--wui-glow-gradient: none` keeps only the blur.

When `header-glow-on-scroll` is set alongside `header-glow`, `web-ui-layout` starts the glow transparent (`opacity: 0`) and ramps it smoothly to `1` as `main` overlaps underneath `header` (over the first `16px`), preventing initial top-row content washout while keeping compact spacing.

See the Classes section of the package README for the full token table.

The layout stacking order is Header (`100`, `--wui-layer-header`) < Auxiliary (`200`, `--wui-layer-auxiliary`) < Banner (`300`, `--wui-layer-banner`) < Tabbar (`400`, `--wui-layer-tabbar`) < Sidebar (`500`, `--wui-layer-sidebar`).

The sidebar card surface uses `--wui-color-surface-sidebar`: light keeps a translucent neutral layer, while dark is one step lighter than `--wui-color-page`, the same as `--wui-color-surface`.

It is independent of `--wui-color-surface-overlay`, which dialog, drawer, and toast share, so the sidebar can adopt a different surface.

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
