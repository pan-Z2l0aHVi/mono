# Tooltip

English | [简体中文](./tooltip.CN.md)

A floating tooltip triggered by hover by default, supporting plain-text `content` attributes, rich `content` slots, custom delays, and configurable trigger gestures.

## Samples

### Basic

Wrap triggers in `<web-ui-tooltip>` with plain-text `content`. Moving the pointer between adjacent tooltips switches immediately.

```tsx
import { lucideCopy, lucideLink, lucideRedo2, lucideTrash2, lucideUndo2 } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="inline-flex items-center gap-1 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-1.5 shadow-xs">
      <web-ui-tooltip content="Undo (⌘Z)">
        <web-ui-button icon size="32" variant="ghost" aria-label="Undo">
          <web-ui-icon icon={lucideUndo2} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="Redo (⇧⌘Z)">
        <web-ui-button icon size="32" variant="ghost" aria-label="Redo">
          <web-ui-icon icon={lucideRedo2} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <div className="mx-1 h-4 w-px bg-(--wui-color-border)"></div>
      <web-ui-tooltip content="Copy selection (⌘C)">
        <web-ui-button icon size="32" variant="ghost" aria-label="Copy">
          <web-ui-icon icon={lucideCopy} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="Copy link">
        <web-ui-button icon size="32" variant="ghost" aria-label="Copy link">
          <web-ui-icon icon={lucideLink} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="Move to trash (⌫)">
        <web-ui-button icon size="32" variant="ghost" aria-label="Delete">
          <web-ui-icon icon={lucideTrash2} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
    </div>
  )
}
```

```vue
<template>
  <div
    class="inline-flex items-center gap-1 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-1.5 shadow-xs"
  >
    <web-ui-tooltip content="Undo (⌘Z)">
      <web-ui-button icon size="32" variant="ghost" aria-label="Undo">
        <web-ui-icon :icon="lucideUndo2" :size="16"></web-ui-icon>
      </web-ui-button>
    </web-ui-tooltip>
    <web-ui-tooltip content="Redo (⇧⌘Z)">
      <web-ui-button icon size="32" variant="ghost" aria-label="Redo">
        <web-ui-icon :icon="lucideRedo2" :size="16"></web-ui-icon>
      </web-ui-button>
    </web-ui-tooltip>
    <div class="mx-1 h-4 w-px bg-(--wui-color-border)"></div>
    <web-ui-tooltip content="Copy selection (⌘C)">
      <web-ui-button icon size="32" variant="ghost" aria-label="Copy">
        <web-ui-icon :icon="lucideCopy" :size="16"></web-ui-icon>
      </web-ui-button>
    </web-ui-tooltip>
    <web-ui-tooltip content="Copy link">
      <web-ui-button icon size="32" variant="ghost" aria-label="Copy link">
        <web-ui-icon :icon="lucideLink" :size="16"></web-ui-icon>
      </web-ui-button>
    </web-ui-tooltip>
    <web-ui-tooltip content="Move to trash (⌫)">
      <web-ui-button icon size="32" variant="ghost" aria-label="Delete">
        <web-ui-icon :icon="lucideTrash2" :size="16"></web-ui-icon>
      </web-ui-button>
    </web-ui-tooltip>
  </div>
</template>

<script setup lang="ts">
import { lucideCopy, lucideLink, lucideRedo2, lucideTrash2, lucideUndo2 } from '@greypan/web-ui/icons'
</script>
```

### Rich content

Replaces plain text with formatted markup via a direct child using `slot="content"`.

```tsx
import { lucideInfo } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-tooltip>
        <web-ui-button icon variant="ghost" aria-label="View shortcuts">
          <web-ui-icon icon={lucideInfo}></web-ui-icon>
        </web-ui-button>
        <div slot="content" className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Keyboard shortcuts</span>
          <span>
            Press <kbd className="rounded border border-(--wui-color-border) px-1 font-mono text-xs">⌘K</kbd> to open
            the command palette
          </span>
        </div>
      </web-ui-tooltip>
      <span className="text-sm text-(--wui-color-text-secondary)">Hover over the icon button</span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-tooltip>
      <web-ui-button icon variant="ghost" aria-label="View shortcuts">
        <web-ui-icon :icon="lucideInfo"></web-ui-icon>
      </web-ui-button>
      <div slot="content" class="flex flex-col gap-1 text-sm">
        <span class="font-semibold">Keyboard shortcuts</span>
        <span>
          Press <kbd class="rounded border border-(--wui-color-border) px-1 font-mono text-xs">⌘K</kbd>
          to open the command palette
        </span>
      </div>
    </web-ui-tooltip>
    <span class="text-sm text-(--wui-color-text-secondary)">Hover over the icon button</span>
  </div>
</template>

<script setup lang="ts">
import { lucideInfo } from '@greypan/web-ui/icons'
</script>
```

### Delay

Adjusts hover timing with `show-delay` and `hide-delay`, and disables all triggers with `disabled`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-tooltip content="Appears without delay" show-delay={0} hide-delay={0}>
        <web-ui-button variant="secondary">Instant tooltip</web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="Does not appear when disabled" disabled>
        <web-ui-button variant="secondary">Disabled tooltip</web-ui-button>
      </web-ui-tooltip>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-tooltip content="Appears without delay" :show-delay="0" :hide-delay="0">
      <web-ui-button variant="secondary">Instant tooltip</web-ui-button>
    </web-ui-tooltip>
    <web-ui-tooltip content="Does not appear when disabled" disabled>
      <web-ui-button variant="secondary">Disabled tooltip</web-ui-button>
    </web-ui-tooltip>
  </div>
</template>
```

### Trigger modes and events

Configure `trigger` with `hover`, `click`, `focus`, or `none`, drive visibility via `show()` / `hide()`, and listen to `open-change`.

```tsx
import type { WebUiTooltip } from '@greypan/web-ui'
import { useRef, useState } from 'react'

export default function Demo() {
  const hint = useRef<WebUiTooltip>(null)
  const [last, setLast] = useState('—')

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-tooltip
          content="Click to open, click again to close"
          trigger="click"
          onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}
        >
          <web-ui-button variant="secondary">Click tooltip</web-ui-button>
        </web-ui-tooltip>
        <web-ui-tooltip
          ref={hint}
          content="Follows show() / hide() only"
          trigger="none"
          onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}
        >
          <web-ui-button variant="secondary" onClick={() => hint.current?.show()}>
            show()
          </web-ui-button>
        </web-ui-tooltip>
        <web-ui-button size="28" variant="secondary" onClick={() => hint.current?.hide()}>
          hide()
        </web-ui-button>
      </div>
      <output className="text-sm text-(--wui-color-text-secondary)">open-change: detail.open = {last}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-tooltip
        content="Click to open, click again to close"
        trigger="click"
        @open-change="last = $event.detail.open ? 'true' : 'false'"
      >
        <web-ui-button variant="secondary">Click tooltip</web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip
        ref="hint"
        content="Follows show() / hide() only"
        trigger="none"
        @open-change="last = $event.detail.open ? 'true' : 'false'"
      >
        <web-ui-button variant="secondary" @click="hint?.show()">show()</web-ui-button>
      </web-ui-tooltip>
      <web-ui-button size="28" variant="secondary" @click="hint?.hide()">hide()</web-ui-button>
    </div>
    <output class="text-sm text-(--wui-color-text-secondary)">open-change: detail.open = {{ last }}</output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiTooltip } from '@greypan/web-ui'
import { ref, useTemplateRef } from 'vue'

const hint = useTemplateRef<WebUiTooltip>('hint')
const last = ref('—')
</script>
```

## API

### Props

| Name               | Description                                                                                                                              | Type               | Default   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | --------- |
| `placement`        | Tooltip placement; defaults to `top`.                                                                                                    | `Placement`        | `'top'`   |
| `trigger`          | Trigger gesture set, separated by spaces or commas: `click`, `hover`, `focus`, `none`; reads back as a comma-separated canonical string. | `string`           | `'hover'` |
| `show-delay`       | Hover-open delay (milliseconds); only hover-originated opens use it.                                                                     | `number`           | `200`     |
| `hide-delay`       | Hover-close delay (milliseconds); only hover-originated closes use it.                                                                   | `number`           | `100`     |
| `disabled`         | Disabled state.                                                                                                                          | `boolean`          | `false`   |
| `offset`           | Distance from the trigger (px).                                                                                                          | `number`           | `6`       |
| `content`          | Hint text, the plain-text alternative to the `content` slot.                                                                             | `string`           | `''`      |
| `open`             | Visibility.                                                                                                                              | `boolean`          | `false`   |
| `isOpen`           | Whether the hint is currently visible (read-only).                                                                                       | `boolean`          | —         |
| `portal`           | Renders in the theme overlay container.                                                                                                  | `boolean`          | `false`   |
| `overlayContainer` | Explicit Portal container (property).                                                                                                    | `OverlayContainer` | —         |

### Events

| Name          | Description                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `open-change` | Dispatched when gestures or `show()` / `hide()` change visibility; `detail.open` is the current state. Writing `open` does not dispatch. |

### Slots

| Name      | Description                                               |
| --------- | --------------------------------------------------------- |
| `default` | The trigger.                                              |
| `content` | Tooltip panel content, replacing the `content` attribute. |

### Methods

| Name       | Description                                                                     |
| ---------- | ------------------------------------------------------------------------------- |
| `show()`   | Opens the tooltip and dispatches `open-change`; available under `none` as well. |
| `hide()`   | Hides the tooltip and dispatches `open-change`; no effect when already hidden.  |
| `toggle()` | Toggles by current visibility and dispatches `open-change`.                     |

### Behavior

Each gesture in `trigger` wires up its own events, and the gestures combine freely. Unknown values are dropped; when no known gesture remains it falls back to the default `hover`.

- `click`: clicking the trigger toggles the hint and clicking outside closes it; keyboard activation (Enter / Space) is treated like a click, with no entrance animation.
- `hover`: pointer entry shows the hint after `show-delay`; once the pointer leaves both the trigger and the panel, it hides after `hide-delay`; focus keeps it open only when `trigger` includes `focus`. Touch pointers do not count.
- `focus`: keyboard focus (`:focus-visible`) shows it right away without an entrance animation; it hides after focus leaves both the trigger and the panel.
- `none`: no gesture moves it, and neither outside clicks nor Escape close it; only the `open` property or `show()` / `hide()` does.

`show-delay` / `hide-delay` only apply to hover-originated opens and closes; clicks, focus and programmatic calls act immediately.

Showing requires `content` text or at least one `slot="content"` node. With no content, gestures do nothing, while `show()` and writing `open` still show an empty panel. Content added while hidden does not show it; clearing the content while visible hides the tooltip immediately without an exit transition.

Outside clicks close tooltips with `click`; focus loss closes those with `focus`. Escape closes every tooltip except those in `none`.

`open` is a self-managed visibility property. Gestures and `show()` / `hide()` update it, and assigning the property directly also shows or hides the tooltip, but that write is silent and does not dispatch `open-change`.

Once a tooltip is shown, moving the pointer to an adjacent tooltip switches immediately.

While open, the tooltip text is written to `aria-description` on the trigger's focusable element, including native controls inside it, and restored on close. The screen-reader description does not use `aria-describedby`: the panel and trigger usually sit in different DOM trees, where IDREFs cannot resolve.

### CSS Custom Properties

| Name                      | Description           | Default                           |
| ------------------------- | --------------------- | --------------------------------- |
| `--wui-tooltip-max-width` | Maximum tooltip width | `240px`                           |
| `--wui-tooltip-font-size` | Tooltip font size     | `13px`                            |
| `--wui-tooltip-color`     | Tooltip text color    | `var(--wui-color-text-secondary)` |

## FAQ

### Why does Tooltip default to hover-only instead of hover and focus?

Keyboard and screen-reader users should get essential information from the trigger's own visible label or `aria-label` without a transient panel popping up on every focus. Treat tooltips as supplementary hints for pointer users, and set `trigger="hover focus"` only when the tooltip genuinely serves as the element's accessible description (for example, on an icon button that also carries `aria-label`).

### How do trigger="none", disabled, and open behave with events and delays?

`none` disables all gestures, outside clicks, and Escape, leaving only `open` and `show()` / `hide()` to toggle visibility; combining `none` with other gestures resolves to `none` with a development warning. Setting `disabled` immediately hides an open tooltip and cancels pending delays without dispatching `open-change`. Writing `open` directly is silent, whereas gestures and `show()` / `hide()` dispatch `open-change`. `show-delay` and `hide-delay` apply only to hover.

### What are the slot requirements for rich content?

The element carrying `slot="content"` must be a direct child of `<web-ui-tooltip>`, and the trigger element in the default slot must not have a `slot` attribute.
