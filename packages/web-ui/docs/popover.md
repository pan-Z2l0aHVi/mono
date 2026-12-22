# Popover

English | [简体中文](./popover.CN.md)

A floating panel anchored to a `trigger` element, supporting `click`, `hover`, `focus`, and `none` trigger modes.

## Samples

### Basic

Click the trigger to toggle a rich floating card, and dismiss it by clicking outside or pressing Escape.

```tsx
import { lucideSparkles } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-popover placement="bottom-start">
      <web-ui-button slot="trigger" variant="secondary">
        <web-ui-icon slot="prefix" size={14} icon={lucideSparkles}></web-ui-icon>
        Release v2.4
      </web-ui-button>
      <div className="flex w-64 flex-col gap-2.5 p-1 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-(--wui-color-text)">Release v2.4.0</span>
          <span className="rounded-full bg-(--wui-color-state-layer-hover) px-2 py-0.5 text-xs text-(--wui-color-text-secondary)">
            Dec 16
          </span>
        </div>
        <p className="m-0 text-(--wui-color-text-secondary)">
          Refined glass overlay depth, smoother spring exit curves, and tighter keyboard focus restoration.
        </p>
        <div className="flex items-center gap-2 pt-1 text-xs text-(--wui-color-text-secondary)">
          <span>3 components updated</span>
          <span>·</span>
          <span>Zero breaking changes</span>
        </div>
      </div>
    </web-ui-popover>
  )
}
```

```vue
<template>
  <web-ui-popover placement="bottom-start">
    <web-ui-button slot="trigger" variant="secondary">
      <web-ui-icon slot="prefix" :size="14" :icon="lucideSparkles"></web-ui-icon>
      Release v2.4
    </web-ui-button>
    <div class="flex w-64 flex-col gap-2.5 p-1 text-sm">
      <div class="flex items-center justify-between gap-2">
        <span class="font-semibold text-(--wui-color-text)">Release v2.4.0</span>
        <span
          class="rounded-full bg-(--wui-color-state-layer-hover) px-2 py-0.5 text-xs text-(--wui-color-text-secondary)"
        >
          Dec 16
        </span>
      </div>
      <p class="m-0 text-(--wui-color-text-secondary)">
        Refined glass overlay depth, smoother spring exit curves, and tighter keyboard focus restoration.
      </p>
      <div class="flex items-center gap-2 pt-1 text-xs text-(--wui-color-text-secondary)">
        <span>3 components updated</span>
        <span>·</span>
        <span>Zero breaking changes</span>
      </div>
    </div>
  </web-ui-popover>
</template>

<script setup lang="ts">
import { lucideSparkles } from '@greypan/web-ui/icons'
</script>
```

### Hover trigger

Set `trigger="hover"` for preview cards that stay open while the pointer moves inside the panel.

```tsx
export default function Demo() {
  return (
    <web-ui-popover trigger="hover" placement="top-start">
      <web-ui-button slot="trigger" variant="ghost">
        <web-ui-avatar slot="prefix" name="Lin Chen" size={22}></web-ui-avatar>
        Lin Chen
      </web-ui-button>
      <div className="flex w-64 flex-col gap-3 p-1 text-sm">
        <div className="flex items-center gap-3">
          <web-ui-avatar name="Lin Chen" size={40}></web-ui-avatar>
          <div className="flex flex-col">
            <span className="font-semibold text-(--wui-color-text)">Lin Chen</span>
            <span className="text-xs text-(--wui-color-text-secondary)">@linchen · Design Systems</span>
          </div>
        </div>
        <p className="m-0 text-(--wui-color-text-secondary)">
          Crafting tactile interaction primitives and cross-framework web components.
        </p>
      </div>
    </web-ui-popover>
  )
}
```

```vue
<template>
  <web-ui-popover trigger="hover" placement="top-start">
    <web-ui-button slot="trigger" variant="ghost">
      <web-ui-avatar slot="prefix" name="Lin Chen" :size="22"></web-ui-avatar>
      Lin Chen
    </web-ui-button>
    <div class="flex w-64 flex-col gap-3 p-1 text-sm">
      <div class="flex items-center gap-3">
        <web-ui-avatar name="Lin Chen" :size="40"></web-ui-avatar>
        <div class="flex flex-col">
          <span class="font-semibold text-(--wui-color-text)">Lin Chen</span>
          <span class="text-xs text-(--wui-color-text-secondary)">@linchen · Design Systems</span>
        </div>
      </div>
      <p class="m-0 text-(--wui-color-text-secondary)">
        Crafting tactile interaction primitives and cross-framework web components.
      </p>
    </div>
  </web-ui-popover>
</template>
```

### Focus trigger

Set `trigger="focus"` or combine gestures like `trigger="click focus"` to open on keyboard focus.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-popover trigger="focus">
        <web-ui-button slot="trigger" variant="secondary">
          Keyboard focus
        </web-ui-button>
        <div className="max-w-xs text-sm">
          Opens when Tab reaches this button and closes once focus leaves; clicking it does not open.
        </div>
      </web-ui-popover>
      <web-ui-popover trigger="click focus" placement="top">
        <web-ui-button slot="trigger" variant="secondary">
          Click or focus
        </web-ui-button>
        <div className="max-w-xs text-sm">Click toggles it, keyboard focus opens it directly.</div>
      </web-ui-popover>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-popover trigger="focus">
      <web-ui-button slot="trigger" variant="secondary">Keyboard focus</web-ui-button>
      <div class="max-w-xs text-sm">
        Opens when Tab reaches this button and closes once focus leaves; clicking it does not open.
      </div>
    </web-ui-popover>
    <web-ui-popover trigger="click focus" placement="top">
      <web-ui-button slot="trigger" variant="secondary">Click or focus</web-ui-button>
      <div class="max-w-xs text-sm">Click toggles it, keyboard focus opens it directly.</div>
    </web-ui-popover>
  </div>
</template>
```

### Controlled open state

Set `trigger="none"` to disable all built-in gestures and control visibility via `open` or `show()` / `hide()` while syncing `open-change`.

```tsx
import type { WebUiPopover } from '@greypan/web-ui'
import { useRef, useState } from 'react'

export default function Demo() {
  const panel = useRef<WebUiPopover>(null)
  const [open, setOpen] = useState(false)

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <web-ui-popover ref={panel} trigger="none" open={open} onopen-change={event => setOpen(event.detail.open)}>
        <web-ui-button slot="trigger" variant="secondary">
          Manual anchor
        </web-ui-button>
        <div className="flex max-w-xs flex-col gap-1 text-sm">
          <span className="font-semibold">none mode</span>
          <span>
            Does not respond to gestures; clicking outside the panel or pressing Escape does not close it either.
          </span>
        </div>
      </web-ui-popover>
      <div className="flex flex-wrap items-center gap-2">
        <web-ui-button size="28" variant="secondary" onClick={() => panel.current?.show()}>
          show()
        </web-ui-button>
        <web-ui-button size="28" variant="secondary" onClick={() => panel.current?.hide()}>
          hide()
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">open = {String(open)}</output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <web-ui-popover ref="panel" trigger="none" :open="open" @open-change="open = $event.detail.open">
      <web-ui-button slot="trigger" variant="secondary">Manual anchor</web-ui-button>
      <div class="flex max-w-xs flex-col gap-1 text-sm">
        <span class="font-semibold">none mode</span>
        <span>
          Does not respond to gestures; clicking outside the panel or pressing Escape does not close it either.
        </span>
      </div>
    </web-ui-popover>
    <div class="flex flex-wrap items-center gap-2">
      <web-ui-button size="28" variant="secondary" @click="panel?.show()">show()</web-ui-button>
      <web-ui-button size="28" variant="secondary" @click="panel?.hide()">hide()</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">open = {{ open }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiPopover } from '@greypan/web-ui'
import { ref, useTemplateRef } from 'vue'

const panel = useTemplateRef<WebUiPopover>('panel')
const open = ref(false)
</script>
```

## API

### Props

| Name               | Description                                                                                                                              | Type               | Default    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ---------- |
| `open`             | Popover visibility.                                                                                                                      | `boolean`          | `false`    |
| `isOpen`           | Whether the panel is currently open (read-only).                                                                                         | `boolean`          | —          |
| `disabled`         | Disabled state.                                                                                                                          | `boolean`          | `false`    |
| `placement`        | Panel placement; defaults to `bottom`.                                                                                                   | `Placement`        | `'bottom'` |
| `offset`           | Distance from the anchor (px).                                                                                                           | `number`           | `8`        |
| `trigger`          | Trigger gesture set, separated by spaces or commas: `click`, `hover`, `focus`, `none`; reads back as a comma-separated canonical string. | `string`           | `'click'`  |
| `show-delay`       | Hover-open delay (milliseconds); only hover-originated opens use it.                                                                     | `number`           | `200`      |
| `hide-delay`       | Hover-close delay (milliseconds); only hover-originated closes use it.                                                                   | `number`           | `100`      |
| `portal`           | Renders in the theme overlay container.                                                                                                  | `boolean`          | `false`    |
| `overlayContainer` | Explicit Portal container (property).                                                                                                    | `OverlayContainer` | —          |
| `aria-label`       | Accessible name for the popover dialog; falls back to the built-in localized label when unset.                                           | `string`           | —          |
| `aria-labelledby`  | IDREF(s) in the host root whose text names the popover dialog (takes precedence over `aria-label`).                                      | `string`           | —          |

### Events

| Name          | Description                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `open-change` | Dispatched when gestures or `show()` / `hide()` change the open state; `detail.open` is the current state. Writing `open` does not dispatch. |

### Slots

| Name      | Description                                   |
| --------- | --------------------------------------------- |
| `trigger` | The trigger; put an interactive element here. |
| `default` | Popover content.                              |

### Methods

| Name       | Description                                                                                |
| ---------- | ------------------------------------------------------------------------------------------ |
| `show()`   | Opens the popover and dispatches `open-change`; no effect when `disabled` or already open. |
| `hide()`   | Closes the popover and dispatches `open-change`; no effect when already closed.            |
| `toggle()` | Toggles according to the current `open` and dispatches `open-change`.                      |

### CSS Custom Properties

| Name                       | Description                                                                                      | Default     |
| -------------------------- | ------------------------------------------------------------------------------------------------ | ----------- |
| `--wui-popover-padding`    | Panel padding; read on open in portal mode.                                                      | `12px 16px` |
| `--wui-popover-max-height` | Panel max height; unconstrained by default. Overflow scrolls with the themed scrollbar when set. | `none`      |

## FAQ

### How do trigger gestures combine and dismiss?

`trigger` accepts any space- or comma-separated combination of `click`, `hover`, `focus`, and `none` (unknown tokens are dropped, and an empty result falls back to `click`). `click` toggles on click or Enter / Space and closes on outside click; `hover` opens after `show-delay` and closes after `hide-delay` when the pointer leaves both the trigger and panel (touch pointers do not trigger hover); `focus` opens immediately on keyboard `:focus-visible` and closes when focus leaves both trigger and panel; `none` disables all gestures, outside clicks, and Escape. Escape closes every mode except `none`, while `none` lets Escape pass through to outer overlays.

### When do show-delay and hide-delay apply?

`show-delay` and `hide-delay` apply only to hover-originated opens and closes. Click, focus, and programmatic `show()` / `hide()` calls act immediately.

### Why did setting open not fire open-change?

`open-change` is dispatched only when gestures or `show()` / `hide()` / `toggle()` change the open state. Assigning the `open` property directly updates visibility silently without dispatching `open-change`.

### What happens when the default slot is empty?

Gestures do not open the popover when the `default` slot has no content (`trigger` does not count), though `show()` and assigning `open` still open an empty panel. Clearing the content while open collapses the panel immediately without an exit transition.

### What element should I put in the trigger slot?

Place an interactive element (such as `<web-ui-button>` or a native `<button>`) as the first element in the `trigger` slot. The component automatically writes `aria-expanded` back to that element.

### How do I handle arrow-key navigation between an input and popover links?

Use `navigatePopoverLinks(event, input, links)`. It handles vertical arrow keys and focus movement while leaving panel visibility, Escape handling, and routing to your app; set `tabindex="-1"` on links when Tab should leave the results region.
