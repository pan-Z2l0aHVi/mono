# Dropdown

English | [简体中文](./dropdown.CN.md)

A dropdown menu that pairs a `trigger` slot with menu items, dividers, group headers, and multi-level submenus inside an overlay panel.

## Samples

### Basic

Place an interactive element in the `trigger` slot and render `<web-ui-dropdown-item>` and `<web-ui-dropdown-divider>` children as the menu.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        Actions
        <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item value="edit">Edit</web-ui-dropdown-item>
      <web-ui-dropdown-item value="copy">Copy</web-ui-dropdown-item>
      <web-ui-dropdown-item value="paste">Paste</web-ui-dropdown-item>
      <web-ui-dropdown-divider></web-ui-dropdown-divider>
      <web-ui-dropdown-item value="delete" disabled>
        Delete
      </web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">
      Actions
      <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
    </web-ui-button>
    <web-ui-dropdown-item value="edit">Edit</web-ui-dropdown-item>
    <web-ui-dropdown-item value="copy">Copy</web-ui-dropdown-item>
    <web-ui-dropdown-item value="paste">Paste</web-ui-dropdown-item>
    <web-ui-dropdown-divider></web-ui-dropdown-divider>
    <web-ui-dropdown-item value="delete" disabled>Delete</web-ui-dropdown-item>
  </web-ui-dropdown>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
</script>
```

### Icons and shortcuts

Use `prefix` and `suffix` slots for icons and shortcut labels, and `<web-ui-dropdown-header>` to title a group.

```tsx
import { lucideChevronDown, lucideCopy, lucideTrash2 } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        File
        <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-header>Edit</web-ui-dropdown-header>
      <web-ui-dropdown-item value="copy">
        <web-ui-icon slot="prefix" size={14} icon={lucideCopy}></web-ui-icon>Copy
        <span slot="suffix" className="opacity-40">
          ⌘C
        </span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item value="delete" disabled>
        <web-ui-icon slot="prefix" size={14} icon={lucideTrash2}></web-ui-icon>Delete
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
    <web-ui-button slot="trigger" variant="secondary">
      File
      <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
    </web-ui-button>
    <web-ui-dropdown-header>Edit</web-ui-dropdown-header>
    <web-ui-dropdown-item value="copy">
      <web-ui-icon slot="prefix" :size="14" :icon="lucideCopy"></web-ui-icon>Copy
      <span slot="suffix" class="opacity-40">⌘C</span>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item value="delete" disabled>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideTrash2"></web-ui-icon>Delete
      <span slot="suffix" class="opacity-40">⌘⌫</span>
    </web-ui-dropdown-item>
  </web-ui-dropdown>
</template>

<script setup lang="ts">
import { lucideChevronDown, lucideCopy, lucideTrash2 } from '@greypan/web-ui/icons'
</script>
```

### Multi-level submenu

Add `submenu` to a menu item and nest child items inside it to open cascading submenus on hover or with arrow keys.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        File
        <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item submenu>
        New
        <web-ui-dropdown-item submenu>
          Office document
          <web-ui-dropdown-item value="word">Word document</web-ui-dropdown-item>
          <web-ui-dropdown-item value="excel">Excel spreadsheet</web-ui-dropdown-item>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item submenu>
          Code file
          <web-ui-dropdown-item value="typescript">TypeScript</web-ui-dropdown-item>
          <web-ui-dropdown-item value="python">Python</web-ui-dropdown-item>
        </web-ui-dropdown-item>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item value="export">Export</web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">
      File
      <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
    </web-ui-button>
    <web-ui-dropdown-item submenu>
      New
      <web-ui-dropdown-item submenu>
        Office document
        <web-ui-dropdown-item value="word">Word document</web-ui-dropdown-item>
        <web-ui-dropdown-item value="excel">Excel spreadsheet</web-ui-dropdown-item>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item submenu>
        Code file
        <web-ui-dropdown-item value="typescript">TypeScript</web-ui-dropdown-item>
        <web-ui-dropdown-item value="python">Python</web-ui-dropdown-item>
      </web-ui-dropdown-item>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item value="export">Export</web-ui-dropdown-item>
  </web-ui-dropdown>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
</script>
```

### Trigger modes

Configure `trigger` with `click`, `hover`, `focus`, or `none` (space- or comma-separated) to control how gestures open the menu.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-dropdown>
        <web-ui-button slot="trigger" variant="secondary">
          Click menu
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item>Edit</web-ui-dropdown-item>
        <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
      </web-ui-dropdown>
      <web-ui-dropdown trigger="hover focus">
        <web-ui-button slot="trigger" variant="secondary">
          Hover or focus
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item>Edit</web-ui-dropdown-item>
        <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
      </web-ui-dropdown>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        Click menu
        <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item>Edit</web-ui-dropdown-item>
      <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
    </web-ui-dropdown>
    <web-ui-dropdown trigger="hover focus">
      <web-ui-button slot="trigger" variant="secondary">
        Hover or focus
        <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item>Edit</web-ui-dropdown-item>
      <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
    </web-ui-dropdown>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
</script>
```

### Placement

Set `placement` (default `bottom-start`) to position the panel, with automatic flipping and shifting when viewport space is tight.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-start gap-3">
      <web-ui-dropdown placement="bottom-start">
        <web-ui-button slot="trigger" variant="secondary">
          bottom-start (default)
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item>New</web-ui-dropdown-item>
        <web-ui-dropdown-item>Open</web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown placement="bottom-end">
        <web-ui-button slot="trigger" variant="secondary">
          bottom-end
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item>New</web-ui-dropdown-item>
        <web-ui-dropdown-item>Open</web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown placement="top-start">
        <web-ui-button slot="trigger" variant="secondary">
          top-start
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item>New</web-ui-dropdown-item>
        <web-ui-dropdown-item>Open</web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown placement="top-end">
        <web-ui-button slot="trigger" variant="secondary">
          top-end
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item>New</web-ui-dropdown-item>
        <web-ui-dropdown-item>Open</web-ui-dropdown-item>
      </web-ui-dropdown>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-start gap-3">
    <web-ui-dropdown placement="bottom-start">
      <web-ui-button slot="trigger" variant="secondary">
        bottom-start (default)
        <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item>New</web-ui-dropdown-item>
      <web-ui-dropdown-item>Open</web-ui-dropdown-item>
    </web-ui-dropdown>

    <web-ui-dropdown placement="bottom-end">
      <web-ui-button slot="trigger" variant="secondary">
        bottom-end
        <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item>New</web-ui-dropdown-item>
      <web-ui-dropdown-item>Open</web-ui-dropdown-item>
    </web-ui-dropdown>

    <web-ui-dropdown placement="top-start">
      <web-ui-button slot="trigger" variant="secondary">
        top-start
        <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item>New</web-ui-dropdown-item>
      <web-ui-dropdown-item>Open</web-ui-dropdown-item>
    </web-ui-dropdown>

    <web-ui-dropdown placement="top-end">
      <web-ui-button slot="trigger" variant="secondary">
        top-end
        <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item>New</web-ui-dropdown-item>
      <web-ui-dropdown-item>Open</web-ui-dropdown-item>
    </web-ui-dropdown>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
</script>
```

### Scrollable long list

Menus taller than the default `280px` maximum height scroll vertically inside the panel, while shorter menus size to fit.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'

const timezones = [
  'UTC-08:00 Pacific Time',
  'UTC-07:00 Mountain Time',
  'UTC-06:00 Central Time',
  'UTC-05:00 Eastern Time',
  'UTC+00:00 London',
  'UTC+01:00 Paris / Berlin',
  'UTC+02:00 Cairo / Athens',
  'UTC+03:00 Moscow / Riyadh',
  'UTC+04:00 Dubai',
  'UTC+05:30 Mumbai',
  'UTC+07:00 Bangkok / Jakarta',
  'UTC+08:00 Beijing / Shanghai / Taipei',
  'UTC+09:00 Tokyo / Seoul',
  'UTC+10:00 Sydney'
]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-dropdown>
        <web-ui-button slot="trigger" variant="secondary">
          Short menu (no scrollbar)
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item value="edit">Edit</web-ui-dropdown-item>
        <web-ui-dropdown-item value="copy">Copy</web-ui-dropdown-item>
        <web-ui-dropdown-item value="archive">Archive</web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown>
        <web-ui-button slot="trigger" variant="secondary">
          Long menu (scrolls past 280px)
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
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
      <web-ui-button slot="trigger" variant="secondary">
        Short menu (no scrollbar)
        <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item value="edit">Edit</web-ui-dropdown-item>
      <web-ui-dropdown-item value="copy">Copy</web-ui-dropdown-item>
      <web-ui-dropdown-item value="archive">Archive</web-ui-dropdown-item>
    </web-ui-dropdown>

    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        Long menu (scrolls past 280px)
        <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item v-for="tz in timezones" :key="tz" :value="tz">{{ tz }}</web-ui-dropdown-item>
    </web-ui-dropdown>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'

const timezones = [
  'UTC-08:00 Pacific Time',
  'UTC-07:00 Mountain Time',
  'UTC-06:00 Central Time',
  'UTC-05:00 Eastern Time',
  'UTC+00:00 London',
  'UTC+01:00 Paris / Berlin',
  'UTC+02:00 Cairo / Athens',
  'UTC+03:00 Moscow / Riyadh',
  'UTC+04:00 Dubai',
  'UTC+05:30 Mumbai',
  'UTC+07:00 Bangkok / Jakarta',
  'UTC+08:00 Beijing / Shanghai / Taipei',
  'UTC+09:00 Tokyo / Seoul',
  'UTC+10:00 Sydney'
]
</script>
```

### Imperative

Call `show()` and `hide()` on the element to open or close all menu levels programmatically, or set `disabled` to block opening.

```tsx
import type { WebUiDropdown } from '@greypan/web-ui'
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useRef } from 'react'

export default function Demo() {
  const menu = useRef<WebUiDropdown>(null)

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="secondary" onClick={() => menu.current?.show()}>
          Call show()
        </web-ui-button>
        <web-ui-button variant="secondary" onClick={() => menu.current?.hide()}>
          Call hide()
        </web-ui-button>
      </div>

      <div className="flex flex-wrap items-start gap-3">
        <web-ui-dropdown ref={menu}>
          <web-ui-button slot="trigger" variant="secondary">
            Imperative menu
            <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
          </web-ui-button>
          <web-ui-dropdown-item value="edit">Edit</web-ui-dropdown-item>
          <web-ui-dropdown-item submenu>
            More
            <web-ui-dropdown-item value="archive">Archive</web-ui-dropdown-item>
          </web-ui-dropdown-item>
        </web-ui-dropdown>

        <web-ui-dropdown disabled>
          <web-ui-button slot="trigger" variant="secondary">
            Disabled menu
            <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
          </web-ui-button>
          <web-ui-dropdown-item>Cannot be opened</web-ui-dropdown-item>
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
      <web-ui-button variant="secondary" @click="menu?.show()">Call show()</web-ui-button>
      <web-ui-button variant="secondary" @click="menu?.hide()">Call hide()</web-ui-button>
    </div>

    <div class="flex flex-wrap items-start gap-3">
      <web-ui-dropdown ref="menu">
        <web-ui-button slot="trigger" variant="secondary">
          Imperative menu
          <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item value="edit">Edit</web-ui-dropdown-item>
        <web-ui-dropdown-item submenu>
          More
          <web-ui-dropdown-item value="archive">Archive</web-ui-dropdown-item>
        </web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown disabled>
        <web-ui-button slot="trigger" variant="secondary">
          Disabled menu
          <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item>Cannot be opened</web-ui-dropdown-item>
      </web-ui-dropdown>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiDropdown } from '@greypan/web-ui'
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useTemplateRef } from 'vue'

const menu = useTemplateRef<WebUiDropdown>('menu')
</script>
```

### Controlled open state

Bind `open` and sync it from `open-change` to control menu visibility from application state.

```tsx
import type { WebUiDropdownItem } from '@greypan/web-ui'
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useCallback, useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [last, setLast] = useState('-')

  // Menu items move into the portal panel when opened, so React's onClick delegation at the root container never sees them; attach a native click here instead.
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
          {open ? 'Close menu' : 'Open menu'}
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">
          State: {open ? 'open' : 'closed'} · Last selection: {last}
        </output>
      </div>

      <web-ui-dropdown open={open} onopen-change={event => setOpen(event.detail.open)}>
        <web-ui-button slot="trigger" variant="secondary">
          Controlled menu
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item ref={handleItemRef} value="edit">
          Edit
        </web-ui-dropdown-item>
        <web-ui-dropdown-item ref={handleItemRef} value="copy">
          Copy
        </web-ui-dropdown-item>
        <web-ui-dropdown-item ref={handleItemRef} value="archive">
          Archive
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
        {{ open ? 'Close menu' : 'Open menu' }}
      </web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">
        State: {{ open ? 'open' : 'closed' }} · Last selection: {{ last }}
      </output>
    </div>

    <web-ui-dropdown :open="open" @open-change="open = $event.detail.open">
      <web-ui-button slot="trigger" variant="secondary">
        Controlled menu
        <web-ui-icon slot="suffix" :size="14" :icon="lucideChevronDown"></web-ui-icon>
      </web-ui-button>
      <web-ui-dropdown-item value="edit" @click="select('Edit')">Edit</web-ui-dropdown-item>
      <web-ui-dropdown-item value="copy" @click="select('Copy')">Copy</web-ui-dropdown-item>
      <web-ui-dropdown-item value="archive" @click="select('Archive')">Archive</web-ui-dropdown-item>
    </web-ui-dropdown>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const open = ref(false)
const last = ref('-')

function select(label: string) {
  last.value = label
  open.value = false
}
</script>
```

## API

### Props

| Name             | Description                                                                                                                              | Type        | Default          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------- |
| `open`           | Menu visibility.                                                                                                                         | `boolean`   | `false`          |
| `disabled`       | Disabled state.                                                                                                                          | `boolean`   | `false`          |
| `match-width`    | Panel width matches the trigger width.                                                                                                   | `boolean`   | `false`          |
| `no-scroll-lock` | Does not lock page scrolling while open.                                                                                                 | `boolean`   | `false`          |
| `placement`      | Panel placement; defaults to `bottom-start`.                                                                                             | `Placement` | `'bottom-start'` |
| `offset`         | Distance from the trigger (px).                                                                                                          | `number`    | `4`              |
| `trigger`        | Trigger gesture set, separated by spaces or commas: `click`, `hover`, `focus`, `none`; reads back as a comma-separated canonical string. | `string`    | `'click'`        |
| `show-delay`     | Hover-open delay (milliseconds); only hover-originated opens use it.                                                                     | `number`    | `200`            |
| `hide-delay`     | Hover-close delay (milliseconds); only hover-originated closes use it.                                                                   | `number`    | `100`            |
| `isOpen`         | Whether the menu is currently open (read-only).                                                                                          | `boolean`   | —                |

### Events

| Name          | Description                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `open-change` | Dispatched when gestures or `show()` / `hide()` change the open state; `detail.open` is the current state. Writing `open` does not dispatch. |

### Slots

| Name      | Description                                |
| --------- | ------------------------------------------ |
| `trigger` | Trigger; put an interactive element in it. |

### Methods

| Name       | Description                                                                  |
| ---------- | ---------------------------------------------------------------------------- |
| `show()`   | Opens the menu and dispatches `open-change`; available under `none` as well. |
| `hide()`   | Closes all levels and dispatches `open-change`.                              |
| `toggle()` | Toggles according to the current `open` and dispatches `open-change`.        |

### CSS Custom Properties

| Name                        | Description                                                                    | Default                             |
| --------------------------- | ------------------------------------------------------------------------------ | ----------------------------------- |
| `--wui-menu-max-height`     | Shared maximum height for menu scroll containers (`dropdown`, `context-menu`)  | `280px`                             |
| `--wui-dropdown-max-height` | Maximum height of the dropdown scroll area (overrides `--wui-menu-max-height`) | `var(--wui-menu-max-height, 280px)` |
| `--wui-overlay-min-width`   | Minimum panel width (cascades to nested submenus when set on the host)         | `200px`                             |

## FAQ

### How do trigger gestures, delays, and none mode interact?

`trigger` defaults to `click` and accepts space- or comma-separated combinations of `click`, `hover`, `focus`, and `none`. Moving the pointer from the trigger into the panel keeps a `hover` menu open, and `show-delay` / `hide-delay` apply only to hover-originated opens and closes (clicks, focus, and programmatic calls act immediately). Outside clicks close menus with `click`, focus loss closes menus with `focus`, and Escape closes any menu except `none`. `none` ignores all gestures, outside clicks, focus loss, and Escape, responding only to `open`, `show()`, or `hide()`; if combined with other gestures, `none` takes precedence.

### Why does clicking a menu item not close a controlled dropdown or fire React onClick?

Clicking a `<web-ui-dropdown-item>` does not close the menu automatically, and assigning `open` directly is silent (does not dispatch `open-change`). Because menu items move into the portal panel when opened, React's root-level `onClick` delegation does not receive clicks on them—attach a native `click` listener via ref and update `open` there.

### What happens when the menu has no visible items?

User gestures (click, keyboard, hover) do nothing when there are no visible root-level menu items, dividers, or headers (`hidden` subtrees do not count). Programmatic `show()` or setting `open` can still open an empty menu, and if the last visible item disappears while open, the menu collapses immediately without an exit transition.

### What should go in the trigger slot for accessibility?

Place an interactive element (such as `<web-ui-button>`) as the first element in the `trigger` slot. The component automatically writes `aria-haspopup="menu"`, `aria-expanded`, and `aria-controls` (pointing to the root menu panel) onto that element.
