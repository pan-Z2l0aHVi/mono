# Context Menu

English | [简体中文](./context-menu.CN.md)

A modal context menu opened by right-click (or optional touch long press), using the first default-slot child as the trigger area and the remaining children as menu items.

## Samples

### Basic

Right-click the first slotted element to open the menu at the pointer.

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
          <span className="text-sm font-medium text-(--wui-color-text)">Design System Cover.png</span>
          <span className="text-xs text-(--wui-color-text-secondary)">
            3840 × 2160 · 4.2 MB · Right-click for actions
          </span>
        </div>
      </div>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideCopy}></web-ui-icon>Copy
        <span slot="suffix" className="opacity-40">
          ⌘C
        </span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideClipboardPaste}></web-ui-icon>Duplicate
        <span slot="suffix" className="opacity-40">
          ⌘D
        </span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucidePencil}></web-ui-icon>Rename
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideDownload}></web-ui-icon>Download
      </web-ui-dropdown-item>
      <web-ui-dropdown-divider></web-ui-dropdown-divider>
      <web-ui-dropdown-item disabled>
        <web-ui-icon slot="prefix" size={14} icon={lucideTrash2}></web-ui-icon>Delete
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
        <span class="text-sm font-medium text-(--wui-color-text)">Design System Cover.png</span>
        <span class="text-xs text-(--wui-color-text-secondary)">3840 × 2160 · 4.2 MB · Right-click for actions</span>
      </div>
    </div>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideCopy"></web-ui-icon>Copy
      <span slot="suffix" class="opacity-40">⌘C</span>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideClipboardPaste"></web-ui-icon>Duplicate
      <span slot="suffix" class="opacity-40">⌘D</span>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucidePencil"></web-ui-icon>Rename
    </web-ui-dropdown-item>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideDownload"></web-ui-icon>Download
    </web-ui-dropdown-item>
    <web-ui-dropdown-divider></web-ui-dropdown-divider>
    <web-ui-dropdown-item disabled>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideTrash2"></web-ui-icon>Delete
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

### Touch long press

Enable `long-press` and configure `long-press-delay` to open the menu by holding on touch devices without affecting mouse right-click.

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
          <span className="text-sm font-medium text-(--wui-color-text)">Quarterly Notes.md</span>
          <span className="text-xs text-(--wui-color-text-secondary)">
            Press and hold for 600 ms on touch, or right-click
          </span>
        </div>
      </div>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucidePencil}></web-ui-icon>Rename
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideFolder}></web-ui-icon>Move to folder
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
        <span class="text-sm font-medium text-(--wui-color-text)">Quarterly Notes.md</span>
        <span class="text-xs text-(--wui-color-text-secondary)"
          >Press and hold for 600 ms on touch, or right-click</span
        >
      </div>
    </div>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucidePencil"></web-ui-icon>Rename
    </web-ui-dropdown-item>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideFolder"></web-ui-icon>Move to folder
    </web-ui-dropdown-item>
  </web-ui-context-menu>
</template>

<script setup lang="ts">
import { lucideFileText, lucideFolder, lucidePencil } from '@greypan/web-ui/icons'
</script>
```

### Scrollable long list

Menus taller than the default `280px` maximum height scroll vertically inside the panel while shorter menus fit their content.

```tsx
import { lucideFile, lucideFolder } from '@greypan/web-ui/icons'

const actions = [
  'New File',
  'New Folder',
  'Rename',
  'Copy Path',
  'Copy Relative Path',
  'Reveal in Finder',
  'Open in Terminal',
  'Cut',
  'Copy',
  'Paste',
  'Format Document',
  'Find All References',
  'Open Timeline',
  'Delete'
]

export default function Demo() {
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      <web-ui-context-menu className="w-full">
        <div className="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs">
          <web-ui-icon icon={lucideFile} size={18} className="text-(--wui-color-text-secondary)"></web-ui-icon>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-(--wui-color-text)">Quick actions</span>
            <span className="text-xs text-(--wui-color-text-secondary)">Right-click · compact menu</span>
          </div>
        </div>
        <web-ui-dropdown-item>Rename</web-ui-dropdown-item>
        <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
        <web-ui-dropdown-item>Delete</web-ui-dropdown-item>
      </web-ui-context-menu>

      <web-ui-context-menu className="w-full">
        <div className="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs">
          <web-ui-icon icon={lucideFolder} size={18} className="text-(--wui-color-text-secondary)"></web-ui-icon>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-(--wui-color-text)">Workspace folder</span>
            <span className="text-xs text-(--wui-color-text-secondary)">Right-click · scrolls past 280px</span>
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
          <span class="text-sm font-medium text-(--wui-color-text)">Quick actions</span>
          <span class="text-xs text-(--wui-color-text-secondary)">Right-click · compact menu</span>
        </div>
      </div>
      <web-ui-dropdown-item>Rename</web-ui-dropdown-item>
      <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
      <web-ui-dropdown-item>Delete</web-ui-dropdown-item>
    </web-ui-context-menu>

    <web-ui-context-menu class="w-full">
      <div
        class="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs"
      >
        <web-ui-icon :icon="lucideFolder" :size="18" class="text-(--wui-color-text-secondary)"></web-ui-icon>
        <div class="flex flex-col gap-0.5">
          <span class="text-sm font-medium text-(--wui-color-text)">Workspace folder</span>
          <span class="text-xs text-(--wui-color-text-secondary)">Right-click · scrolls past 280px</span>
        </div>
      </div>
      <web-ui-dropdown-item v-for="action in actions" :key="action">{{ action }}</web-ui-dropdown-item>
    </web-ui-context-menu>
  </div>
</template>

<script setup lang="ts">
import { lucideFile, lucideFolder } from '@greypan/web-ui/icons'

const actions = [
  'New File',
  'New Folder',
  'Rename',
  'Copy Path',
  'Copy Relative Path',
  'Reveal in Finder',
  'Open in Terminal',
  'Cut',
  'Copy',
  'Paste',
  'Format Document',
  'Find All References',
  'Open Timeline',
  'Delete'
]
</script>
```

### Disabled and events

Set `disabled` to suppress opening via right-click or `openAt()`, and listen to `open-change` for open and close transitions.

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
          <span>{disabled ? 'Menu disabled — right-click is suppressed' : 'Right-click this card'}</span>
        </div>
        <web-ui-dropdown-item>Edit</web-ui-dropdown-item>
        <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
      </web-ui-context-menu>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="secondary" onClick={() => setDisabled(value => !value)}>
          {disabled ? 'Enable menu' : 'Disable menu'}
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
        <span>{{ disabled ? 'Menu disabled — right-click is suppressed' : 'Right-click this card' }}</span>
      </div>
      <web-ui-dropdown-item>Edit</web-ui-dropdown-item>
      <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
    </web-ui-context-menu>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button variant="secondary" @click="disabled = !disabled">
        {{ disabled ? 'Enable menu' : 'Disable menu' }}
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

### Props

| Name               | Description                                                                         | Type      | Default |
| ------------------ | ----------------------------------------------------------------------------------- | --------- | ------- |
| `disabled`         | Neither right-click nor `openAt()` opens the menu; no visual greying out.           | `boolean` | `false` |
| `no-scroll-lock`   | Allows the background to scroll while open.                                         | `boolean` | `false` |
| `long-press`       | Opens the menu on a touch long press (opt-in; the mouse always uses `contextmenu`). | `boolean` | `false` |
| `long-press-delay` | How long the press must be held before the long press triggers (ms).                | `number`  | `500`   |

### Events

| Name          | Description                                                   |
| ------------- | ------------------------------------------------------------- |
| `open-change` | The menu opens or closes; `detail.open` is the current state. |

### Slots

| Name      | Description                                                                      |
| --------- | -------------------------------------------------------------------------------- |
| `default` | The first element is the trigger area and the remaining elements are menu items. |

### Methods

| Name           | Description                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `openAt(x, y)` | Opens the menu at viewport coordinates `(x, y)`; an imperative open dispatches no `open-change`. |
| `close()`      | Closes the menu; an imperative close dispatches no `open-change`.                                |

### CSS Custom Properties

| Name                                  | Description                                                                                                        | Default                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `--wui-context-menu-safe-area-bottom` | Bottom inset that a touch menu must leave free (set to `0px` or override `--wui-safe-area-bottom: 0px` to opt out) | `var(--wui-safe-area-bottom, env(safe-area-inset-bottom, 0px))` |
| `--wui-menu-max-height`               | Shared maximum height for menu scroll containers (`dropdown`, `context-menu`)                                      | `280px`                                                         |
| `--wui-context-menu-max-height`       | Maximum height of the context menu scroll area (overrides `--wui-menu-max-height`)                                 | `var(--wui-menu-max-height, 280px)`                             |
| `--wui-overlay-min-width`             | Minimum panel width (cascades to nested submenus when set on the host)                                             | `200px`                                                         |

## FAQ

### Which menu item components are supported and how can keyboard users open the menu?

Use `<web-ui-dropdown-item>`, `<web-ui-dropdown-divider>`, and `<web-ui-dropdown-header>` as children after the trigger element; keyboard navigation and submenu hover work automatically. When the trigger area has focus, holding Space for `500ms` or pressing the ContextMenu key opens the menu, while a short Space press preserves the trigger's normal action and Space inside nested interactive or editable controls remains theirs.

### How does touch long-press positioning differ from mouse right-click?

`long-press` is touch-only and opt-in: holding for `long-press-delay` (`500ms` by default) opens the menu centered horizontally below the press point, flipping above when space is tight and staying clear of `--wui-context-menu-safe-area-bottom`. Scrolling during the hold cancels it, and browser-synthesized `contextmenu` / `click` events for that touch are ignored. Mouse right-clicks always open from the cursor's top-left corner regardless of viewport width.

### Why does clicking outside only close the menu, and why does disabled not grey out the trigger?

While open, the menu is modal so pointer events do not reach the page underneath (preventing accidental clicks on rows, checkboxes, or links behind it); after activating an item, the page becomes interactive again during the ~`160ms` exit transition. `disabled` only suppresses menu opening (`contextmenu` and `openAt()`) without styling the trigger element, so style any disabled appearance on your trigger content directly.

### Can I conditionally add, remove, or reorder menu items while the menu is open?

Yes. You can safely use conditional rendering (such as Vue `v-if`) to add, remove, or reorder menu items while the menu is open without manually re-inserting nodes into the host.

### How does focus return work when closing or activating a menu item?

On close, focus returns to the element that held focus before the menu opened. When a menu item is activated, focus is returned early at click time so if your item handler moves focus elsewhere (such as into an inline editor), focus stays on the new target and blur-to-commit inputs are not prematurely triggered.
