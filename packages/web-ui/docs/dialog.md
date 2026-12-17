# Dialog

English | [简体中文](./dialog.CN.md)

A modal dialog with a built-in header, scrollable body, and footer, or a `headless` overlay mode for fully custom card layouts.

## Samples

### Basic

Control visibility with `open` and sync Escape or backdrop closes back through `open-change`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [changes, setChanges] = useState(0)
  const [last, setLast] = useState('-')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-button onClick={() => setOpen(true)}>Open dialog</web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">
        open-change: {changes} times · last detail.open = {last}
      </output>
      <web-ui-dialog
        open={open}
        heading="Confirm action"
        onopen-change={event => {
          setChanges(value => value + 1)
          setLast(event.detail.open ? 'true' : 'false')
          setOpen(event.detail.open)
        }}
      >
        <p className="m-0">This cannot be undone. Continue anyway?</p>
        <web-ui-button slot="footer" full variant="secondary" onClick={() => setOpen(false)}>
          Cancel
        </web-ui-button>
        <web-ui-button slot="footer" full variant="danger" onClick={() => setOpen(false)}>
          Delete
        </web-ui-button>
      </web-ui-dialog>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-button @click="open = true">Open dialog</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">
      open-change: {{ changes }} times · last detail.open = {{ last }}
    </output>
    <web-ui-dialog :open="open" heading="Confirm action" @open-change="onOpenChange">
      <p class="m-0">This cannot be undone. Continue anyway?</p>
      <web-ui-button slot="footer" full variant="secondary" @click="open = false">Cancel</web-ui-button>
      <web-ui-button slot="footer" full variant="danger" @click="open = false">Delete</web-ui-button>
    </web-ui-dialog>
  </div>
</template>

<script setup lang="ts">
import type { WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const open = ref(false)
const changes = ref(0)
const last = ref('-')

function onOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  changes.value += 1
  last.value = event.detail.open ? 'true' : 'false'
  open.value = event.detail.open
}
</script>
```

### Horizontal footer

Set `footer-orientation="horizontal"` to lay out footer actions in one row (add `full` on buttons to share width evenly).

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-button onClick={() => setOpen(true)}>Open dialog</web-ui-button>
      <web-ui-dialog
        open={open}
        footerOrientation="horizontal"
        heading="Save this message?"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p className="m-0">
          This message has not been sent and contains unsaved changes. Save it as a draft to work on later.
        </p>
        <web-ui-button slot="footer" full variant="secondary" onClick={() => setOpen(false)}>
          Discard
        </web-ui-button>
        <web-ui-button slot="footer" full variant="primary" onClick={() => setOpen(false)}>
          Save draft
        </web-ui-button>
      </web-ui-dialog>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-button @click="open = true">Open dialog</web-ui-button>
    <web-ui-dialog
      :open="open"
      footer-orientation="horizontal"
      heading="Save this message?"
      @open-change="open = $event.detail.open"
    >
      <p class="m-0">
        This message has not been sent and contains unsaved changes. Save it as a draft to work on later.
      </p>
      <web-ui-button slot="footer" full variant="secondary" @click="open = false">Discard</web-ui-button>
      <web-ui-button slot="footer" full variant="primary" @click="open = false">Save draft</web-ui-button>
    </web-ui-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### No backdrop close

Set `no-backdrop-close` to ignore backdrop clicks while keeping Escape and footer buttons active.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-button onClick={() => setOpen(true)}>Open dialog</web-ui-button>
      <web-ui-dialog
        open={open}
        noBackdropClose
        heading="The backdrop will not close this"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p className="m-0">Clicking outside the card does nothing. Use the button below or Escape to close it.</p>
        <web-ui-button slot="footer" full variant="secondary" onClick={() => setOpen(false)}>
          Close
        </web-ui-button>
      </web-ui-dialog>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-button @click="open = true">Open dialog</web-ui-button>
    <web-ui-dialog
      :open="open"
      no-backdrop-close
      heading="The backdrop will not close this"
      @open-change="open = $event.detail.open"
    >
      <p class="m-0">Clicking outside the card does nothing. Use the button below or Escape to close it.</p>
      <web-ui-button slot="footer" full variant="secondary" @click="open = false">Close</web-ui-button>
    </web-ui-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### Closable without footer

Add `closable` to show the built-in top-right close button when no footer actions are needed.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-button onClick={() => setOpen(true)}>Open dialog</web-ui-button>
      <web-ui-dialog
        open={open}
        closable
        heading="Close button only"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p className="m-0">This dialog has no footer. Close it with the top-right button, Escape, or the backdrop.</p>
      </web-ui-dialog>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-button @click="open = true">Open dialog</web-ui-button>
    <web-ui-dialog :open="open" closable heading="Close button only" @open-change="open = $event.detail.open">
      <p class="m-0">This dialog has no footer. Close it with the top-right button, Escape, or the backdrop.</p>
    </web-ui-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### Controlled closing

Enable `controlled` so Escape, backdrop clicks, and the close button only request closure via `open-change` until your app updates `open`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [requests, setRequests] = useState(0)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-button onClick={() => setOpen(true)}>Open dialog</web-ui-button>
      <web-ui-dialog
        open={open}
        controlled
        heading="Unsaved changes"
        onopen-change={event => {
          if (!event.detail.open) setRequests(count => count + 1)
        }}
      >
        <p className="m-0">Escape and the backdrop only request closing; without write-back it stays open.</p>
        <output className="block text-sm text-(--wui-color-text-secondary)">Close requests blocked: {requests}</output>
        <web-ui-button slot="footer" full variant="secondary" onClick={() => setOpen(false)}>
          Discard changes
        </web-ui-button>
      </web-ui-dialog>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-button @click="open = true">Open dialog</web-ui-button>
    <web-ui-dialog :open="open" controlled heading="Unsaved changes" @open-change="onOpenChange">
      <p class="m-0">Escape and the backdrop only request closing; without write-back it stays open.</p>
      <output class="block text-sm text-(--wui-color-text-secondary)">Close requests blocked · {{ requests }}</output>
      <web-ui-button slot="footer" full variant="secondary" @click="open = false">Discard changes</web-ui-button>
    </web-ui-dialog>
  </div>
</template>

<script setup lang="ts">
import type { WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const open = ref(false)
const requests = ref(0)

function onOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (!event.detail.open) requests.value += 1
}
</script>
```

### Headless

Use `headless` to keep only the modal overlay, animations, and scroll lock while rendering your own card chrome and `aria-dialog-label`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-button onClick={() => setOpen(true)}>Open image details</web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">headless dialog: {open ? 'open' : 'closed'}</output>
      <web-ui-dialog
        open={open}
        headless
        ref={element => {
          if (element) element.ariaDialogLabel = 'Image details'
        }}
        onopen-change={event => setOpen(event.detail.open)}
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="m-0 text-base font-semibold">Morning in the mountains</h2>
              <span className="text-xs text-(--wui-color-text-secondary)">3840 × 2160 · JPEG</span>
            </div>
            <web-ui-button variant="secondary" onClick={() => setOpen(false)}>
              Close
            </web-ui-button>
          </div>
          <div className="flex h-32 items-center justify-center rounded-lg bg-(--wui-color-surface-glass) text-sm text-(--wui-color-text-secondary)">
            Preview area drawn by the page
          </div>
          <web-ui-button variant="primary" onClick={() => setOpen(false)}>
            Done
          </web-ui-button>
        </div>
      </web-ui-dialog>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-button @click="open = true">Open image details</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)"> headless dialog: {{ open ? 'open' : 'closed' }} </output>
    <web-ui-dialog :open="open" headless aria-dialog-label="Image details" @open-change="open = $event.detail.open">
      <div class="flex flex-col gap-4">
        <div class="flex items-start justify-between gap-3">
          <div class="flex flex-col gap-1">
            <h2 class="m-0 text-base font-semibold">Morning in the mountains</h2>
            <span class="text-xs text-(--wui-color-text-secondary)">3840 × 2160 · JPEG</span>
          </div>
          <web-ui-button variant="secondary" @click="open = false">Close</web-ui-button>
        </div>
        <div
          class="flex h-32 items-center justify-center rounded-lg bg-(--wui-color-surface-glass) text-sm text-(--wui-color-text-secondary)"
        >
          Preview area drawn by the page
        </div>
        <web-ui-button variant="primary" @click="open = false">Done</web-ui-button>
      </div>
    </web-ui-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### Custom close button size

Set `--wui-dialog-close-size` (default `26px`) to resize the built-in close button and scale its icon proportionally.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>Open</web-ui-button>
      <web-ui-dialog
        closable
        open={open}
        heading="Example"
        style={{ '--wui-dialog-close-size': '34px' }}
        onopen-change={event => setOpen(event.detail.open)}
      >
        Example
      </web-ui-dialog>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">Open</web-ui-button>
  <web-ui-dialog
    closable
    :open="open"
    heading="Example"
    style="--wui-dialog-close-size: 34px"
    @open-change="open = $event.detail.open"
  >
    Example
  </web-ui-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue'
const open = ref(false)
</script>
```

## API

### Props

| Name                 | Description                                                                                           | Type                         | Default      |
| -------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------- | ------------ |
| `open`               | Dialog visibility.                                                                                    | `boolean`                    | `false`      |
| `closable`           | Shows the built-in close button.                                                                      | `boolean`                    | `false`      |
| `footer-orientation` | Footer action orientation.                                                                            | `'vertical' \| 'horizontal'` | `'vertical'` |
| `no-scroll-lock`     | Does not lock page scrolling while open.                                                              | `boolean`                    | `false`      |
| `no-backdrop-close`  | Prevents closing by clicking the backdrop.                                                            | `boolean`                    | `false`      |
| `no-escape-close`    | Prevents closing with the Escape key.                                                                 | `boolean`                    | `false`      |
| `controlled`         | Escape and the backdrop only request `open=false`, which your app writes back.                        | `boolean`                    | `false`      |
| `heading`            | Title text, the fallback when the `header` slot is empty (ignored under `headless`).                  | `string`                     | `''`         |
| `headless`           | Keeps only the overlay behavior; the built-in heading bar, content area, and footer are not rendered. | `boolean`                    | `false`      |
| `aria-dialog-label`  | Accessible name of the dialog; required under `headless`. `dialog-label` also works.                  | `string`                     | `''`         |
| `aria-close-label`   | Accessible name of the built-in close button; falls back to the built-in English copy (`Close`).      | `string`                     | `''`         |

### Events

| Name          | Description                                                                           |
| ------------- | ------------------------------------------------------------------------------------- |
| `open-change` | The open state changed; `detail.open` is the requested target state.                  |
| `closed`      | Dispatched after the close animation ends and the native dialog leaves the top layer. |

### Slots

| Name      | Description                                                                           |
| --------- | ------------------------------------------------------------------------------------- |
| `default` | Body content.                                                                         |
| `header`  | Heading bar at the top of the card; when it has content it takes over from `heading`. |
| `footer`  | Action area at the bottom.                                                            |

### Methods

| Name          | Description                                                 |
| ------------- | ----------------------------------------------------------- |
| `showModal()` | Opens the dialog, equivalent to setting `open` to `true`.   |
| `close()`     | Closes the dialog, equivalent to setting `open` to `false`. |

### CSS Custom Properties

| Name                              | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Default                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `--wui-dialog-width`              | Dialog width                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `360px`                                      |
| `--wui-dialog-max-height`         | Maximum height of the content area, not of the whole card. See the height semantics note for the whole-card conversion                                                                                                                                                                                                                                                                                                                                                                                                                         | `90vh` / `min(90vh, 90dvh)` (dvh engines)    |
| `--wui-dialog-close-top`          | Offset of the `closable` button from the top of the card                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `20px`                                       |
| `--wui-dialog-close-right`        | Offset of the `closable` button from the right edge of the card                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `20px`                                       |
| `--wui-dialog-overlay-bg`         | Backdrop background color                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `var(--wui-color-backdrop)`                  |
| `--wui-dialog-bg`                 | Glass card background color, falling back to `rgb(248 248 252 / 0.92)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `var(--wui-color-surface-overlay)`           |
| `--wui-dialog-padding`            | Block-axis padding of the card. The card itself has no inline padding: the heading bar, content area, and footer each carry their own horizontal padding, see `--wui-dialog-inline-padding`                                                                                                                                                                                                                                                                                                                                                    | `20px 24px 24px`                             |
| `--wui-dialog-inline-padding`     | Horizontal padding of the heading bar, the content area, and the footer. The card itself has no inline padding, so the content area's scrollport (its border box) coincides with the card's inner edge and the scrollbar sits flush, while the content keeps this inset. Defaults to `--wui-space-6`                                                                                                                                                                                                                                           | `24px`                                       |
| `--wui-dialog-title-gap`          | Space below the title                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `16px`                                       |
| `--wui-dialog-desc-gap`           | Space below the body content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `24px`                                       |
| `--wui-dialog-desc-focus-padding` | Focus ring allowance reserved on the content area's block axis. The content area is both a scroll container and, because one axis must not be `visible`, a clipping box, so the ring of a control flush with its top or bottom edge is clipped by the padding box; this allowance covers the `5px` ring (`offset: 2` + `width: 3`). Horizontal ring allowance comes from `--wui-dialog-inline-padding` (24px ≫ 5px), so this token only applies to the block axis. A paired negative margin keeps the heading bar and footer heights unchanged | `6px`                                        |
| `--wui-dialog-footer-gap`         | Gap between footer buttons when stacked vertically. The token does not apply when `footer-orientation="horizontal"`, where the gap is fixed to the global `--wui-space-3`.                                                                                                                                                                                                                                                                                                                                                                     | `10px`                                       |
| `--wui-dialog-footer-justify`     | The footer's `justify-content`. The horizontal mode supplies a different default; this token can adjust the alignment                                                                                                                                                                                                                                                                                                                                                                                                                          | `flex-end` (default) / `center` (horizontal) |
| `--wui-dialog-scale-enter`        | Enter scale start point: the card shrinks from `1.1` to `1`, reversed on exit                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `1.1`                                        |

## FAQ

### How do header, heading, footer, and closable work together?

When the `header` slot has content it replaces `heading`; when both are empty the header bar is hidden. The `footer` slot stacks actions vertically by default (buttons keep their intrinsic width unless given `full`) and switches to a single centered row with `--wui-space-3` spacing under `footer-orientation="horizontal"`. Enabling `closable` renders the top-right close button in both default and `headless` modes (positioned via `--wui-dialog-close-top` and `--wui-dialog-close-right`, `20px` by default), with automatic space reserved in the default header bar.

### What is the difference between open-change and closed, and how does controlled work?

`open-change` fires when the user requests a state change via Escape, backdrop click, or the `closable` button (`detail.open` carries the requested state); programmatic updates to `open`, `showModal()`, or `close()` do not fire `open-change`. With `controlled`, user close actions only dispatch `open-change` and leave the dialog open until your app sets `open` to `false`. `closed` fires after the exit animation completes and the native `<dialog>` leaves the top layer—use it for post-close cleanup such as resetting form state.

### Why does dynamic :no-escape-close="cond" stay true in Vue templates?

In Vue templates, `:no-escape-close="cond"` and `:no-backdrop-close="cond"` serialize `false` as the attribute string `"false"`, which Lit treats as `true` because the boolean attribute is present. Use DOM property binding (`.noEscapeClose="cond"`, `.noBackdropClose="cond"`) or omit the attribute when false (`:no-escape-close="cond || undefined"`).

### How does Escape key handling work when multiple overlays are open?

One Escape press closes only the innermost open overlay across participating components (`popover`, `select`, `autocomplete`, `dropdown`, `context-menu`, `drawer`, `dialog`, and `image-preview`). For example, if a select is open inside a dialog, the first Escape closes the select and the second closes the dialog; sibling overlays close topmost by open order.

### What does --wui-dialog-max-height limit, and how does headless height behave?

In default mode, `--wui-dialog-max-height` caps the scrollable content area rather than the entire card, while the header and footer size to their content. In `headless` mode, `--wui-dialog-max-height` is not used: the card hugs its content up to viewport height and scrolls internally, while the `closable` button stays pinned at `--wui-dialog-close-top` / `--wui-dialog-close-right`.

### How should I provide an accessible name for headless dialogs (including in React)?

In default mode, a visible header bar automatically provides the dialog's accessible name unless `aria-dialog-label` is set. In `headless` mode there is no built-in header, so provide `aria-dialog-label` (or associate your own heading element); in React, set the `ariaDialogLabel` property via a ref (or use `dialog-label`) so React does not warn on the non-standard `aria-*` attribute name.
