# Drawer

English | [简体中文](./drawer.CN.md)

A native `<dialog>`-based side drawer supporting four slide-in placements, nested or sibling stacking, drag-to-close, full-screen snapping, and page shift.

## Samples

### Basic

Set `placement` for the slide-in direction and `heading` for a fallback title when no `header` slot is provided.

```tsx
import { useState } from 'react'

type Placement = 'right' | 'left' | 'top' | 'bottom'

const placements: { label: string; value: Placement }[] = [
  { label: 'Right', value: 'right' },
  { label: 'Left', value: 'left' },
  { label: 'Top', value: 'top' },
  { label: 'Bottom', value: 'bottom' }
]

const labels: Record<Placement, string> = {
  right: 'right',
  left: 'left',
  top: 'top',
  bottom: 'bottom'
}

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<Placement>('right')

  function openFrom(next: Placement) {
    setPlacement(next)
    setOpen(true)
  }

  return (
    <>
      <div className="flex flex-wrap gap-3">
        {placements.map(item => (
          <web-ui-button key={item.value} onClick={() => openFrom(item.value)}>
            {item.label}
          </web-ui-button>
        ))}
      </div>

      <web-ui-drawer
        open={open}
        placement={placement}
        heading="Settings"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p>Slides in from the {labels[placement]}. Press Escape or click the backdrop to close.</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-3">
    <web-ui-button v-for="item in placements" :key="item.value" @click="openFrom(item.value)">
      {{ item.label }}
    </web-ui-button>
  </div>

  <web-ui-drawer :open="open" :placement="placement" heading="Settings" @open-change="open = $event.detail.open">
    <p>Slides in from the {{ labels[placement] }}. Press Escape or click the backdrop to close.</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

type Placement = 'right' | 'left' | 'top' | 'bottom'

const placements: { label: string; value: Placement }[] = [
  { label: 'Right', value: 'right' },
  { label: 'Left', value: 'left' },
  { label: 'Top', value: 'top' },
  { label: 'Bottom', value: 'bottom' }
]

const labels: Record<Placement, string> = {
  right: 'right',
  left: 'left',
  top: 'top',
  bottom: 'bottom'
}

const open = ref(false)
const placement = ref<Placement>('right')

function openFrom(next: Placement) {
  placement.value = next
  open.value = true
}
</script>
```

### Imperative

Control an unbound drawer imperatively with `show()` and `close()` on the element ref.

```tsx
import type { WebUiDrawer } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const drawer = useRef<WebUiDrawer>(null)

  return (
    <>
      <web-ui-button onClick={() => drawer.current?.show()}>Open drawer</web-ui-button>

      <web-ui-drawer ref={drawer} heading="Imperative drawer" closable>
        <p>Opened by show(); the close button in the top-right corner, Escape, and the backdrop all close it.</p>
        <web-ui-button slot="footer" variant="secondary" full onClick={() => drawer.current?.close()}>
          Call close()
        </web-ui-button>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="drawer?.show()">Open drawer</web-ui-button>

  <web-ui-drawer ref="drawer" heading="Imperative drawer" closable>
    <p>Opened by show(); the close button in the top-right corner, Escape, and the backdrop all close it.</p>
    <web-ui-button slot="footer" variant="secondary" full @click="drawer?.close()">Call close()</web-ui-button>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import type { WebUiDrawer } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const drawer = useTemplateRef<WebUiDrawer>('drawer')
</script>
```

### Custom size

Adjust drawer width for left/right placements with `--wui-drawer-width` and height for top/bottom placements with `--wui-drawer-height`.

```tsx
import type { CSSProperties } from 'react'
import { useState } from 'react'

type Placement = 'right' | 'left' | 'top' | 'bottom'

const sizes: { label: string; placement: Placement; size: string }[] = [
  { label: 'Right 400px', placement: 'right', size: '400px' },
  { label: 'Left 260px', placement: 'left', size: '260px' },
  { label: 'Top 400px', placement: 'top', size: '400px' },
  { label: 'Bottom 160px', placement: 'bottom', size: '160px' }
]

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState(sizes[0])

  const vertical = current.placement === 'top' || current.placement === 'bottom'

  return (
    <>
      <div className="flex flex-wrap gap-3">
        {sizes.map(item => (
          <web-ui-button
            key={item.label}
            onClick={() => {
              setCurrent(item)
              setOpen(true)
            }}
          >
            {item.label}
          </web-ui-button>
        ))}
      </div>

      <web-ui-drawer
        open={open}
        placement={current.placement}
        heading={current.label}
        onopen-change={event => setOpen(event.detail.open)}
        style={
          {
            '--wui-drawer-width': vertical ? undefined : current.size,
            '--wui-drawer-height': vertical ? current.size : undefined
          } as CSSProperties
        }
      >
        <p>Current size: {current.size}</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-3">
    <web-ui-button v-for="item in sizes" :key="item.label" @click="openWith(item)">
      {{ item.label }}
    </web-ui-button>
  </div>

  <web-ui-drawer
    :open="open"
    :placement="current.placement"
    :heading="current.label"
    :style="{
      '--wui-drawer-width': vertical ? undefined : current.size,
      '--wui-drawer-height': vertical ? current.size : undefined
    }"
    @open-change="open = $event.detail.open"
  >
    <p>Current size: {{ current.size }}</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

type Placement = 'right' | 'left' | 'top' | 'bottom'

const sizes: { label: string; placement: Placement; size: string }[] = [
  { label: 'Right 400px', placement: 'right', size: '400px' },
  { label: 'Left 260px', placement: 'left', size: '260px' },
  { label: 'Top 400px', placement: 'top', size: '400px' },
  { label: 'Bottom 160px', placement: 'bottom', size: '160px' }
]

const open = ref(false)
const current = ref(sizes[0])
const vertical = computed(() => current.value.placement === 'top' || current.value.placement === 'bottom')

function openWith(item: (typeof sizes)[number]) {
  current.value = item
  open.value = true
}
</script>
```

### Header

Replace the built-in title bar with the `header` slot, or omit both `heading` and `header` to render no title area.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [customHeader, setCustomHeader] = useState(false)
  const [noHeader, setNoHeader] = useState(false)

  return (
    <>
      <div className="flex flex-wrap gap-3">
        <web-ui-button onClick={() => setCustomHeader(true)}>Custom header</web-ui-button>
        <web-ui-button onClick={() => setNoHeader(true)}>No header</web-ui-button>
      </div>

      <web-ui-drawer open={customHeader} closable onopen-change={event => setCustomHeader(event.detail.open)}>
        <div slot="header" className="flex items-baseline gap-2 px-5 py-4">
          <strong className="text-lg">Account settings</strong>
          <span className="text-xs text-(--wui-color-text-secondary)">Saved</span>
        </div>
        <p>
          The content of the header slot is entirely up to your app; the close button is still provided by the
          component.
        </p>
      </web-ui-drawer>

      <web-ui-drawer open={noHeader} onopen-change={event => setNoHeader(event.detail.open)}>
        <p>With no heading and no header slot, the title area takes no space.</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-3">
    <web-ui-button @click="customHeader = true">Custom header</web-ui-button>
    <web-ui-button @click="noHeader = true">No header</web-ui-button>
  </div>

  <web-ui-drawer :open="customHeader" closable @open-change="customHeader = $event.detail.open">
    <div slot="header" class="flex items-baseline gap-2 px-5 py-4">
      <strong class="text-lg">Account settings</strong>
      <span class="text-xs text-(--wui-color-text-secondary)">Saved</span>
    </div>
    <p>
      The content of the header slot is entirely up to your app; the close button is still provided by the component.
    </p>
  </web-ui-drawer>

  <web-ui-drawer :open="noHeader" @open-change="noHeader = $event.detail.open">
    <p>With no heading and no header slot, the title area takes no space.</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const customHeader = ref(false)
const noHeader = ref(false)
</script>
```

### Close button

Enable `closable` to show a fixed close button in the top-right corner of the header.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [closable, setClosable] = useState(true)

  return (
    <>
      <div className="flex items-center gap-3">
        <web-ui-button onClick={() => setOpen(true)}>Open drawer</web-ui-button>
        <web-ui-checkbox checked={closable} onChange={event => setClosable(event.currentTarget.checked)}>
          Show close button
        </web-ui-checkbox>
      </div>

      <web-ui-drawer
        open={open}
        heading="Close button"
        closable={closable}
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p>The close button is controlled by closable; after closing, you can check it again and reopen to compare.</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-3">
    <web-ui-button @click="open = true">Open drawer</web-ui-button>
    <web-ui-checkbox :checked="closable" @change="closable = $event.target.checked">
      Show close button
    </web-ui-checkbox>
  </div>

  <web-ui-drawer :open="open" heading="Close button" :closable="closable" @open-change="open = $event.detail.open">
    <p>The close button is controlled by closable; after closing, you can check it again and reopen to compare.</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
const closable = ref(true)
</script>
```

### Footer actions

Use the `footer` slot for bottom action buttons that stay pinned while the body scrolls.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>Edit profile</web-ui-button>

      <web-ui-drawer open={open} heading="Edit profile" onopen-change={event => setOpen(event.detail.open)}>
        <div className="flex flex-col gap-3">
          {Array.from({ length: 12 }, (_, index) => (
            <p key={index} className="m-0">
              Line {index + 1}, used to demonstrate body scrolling.
            </p>
          ))}
        </div>

        <div slot="footer" className="flex gap-3">
          <web-ui-button variant="secondary" full onClick={() => setOpen(false)}>
            Cancel
          </web-ui-button>
          <web-ui-button full onClick={() => setOpen(false)}>
            Save
          </web-ui-button>
        </div>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">Edit profile</web-ui-button>

  <web-ui-drawer :open="open" heading="Edit profile" @open-change="open = $event.detail.open">
    <div class="flex flex-col gap-3">
      <p v-for="index in 12" :key="index" class="m-0">Line {{ index }}, used to demonstrate body scrolling.</p>
    </div>

    <div slot="footer" class="flex gap-3">
      <web-ui-button variant="secondary" full @click="open = false">Cancel</web-ui-button>
      <web-ui-button full @click="open = false">Save</web-ui-button>
    </div>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### Scroll lock

Add `no-scroll-lock` to keep the background page scrollable while the drawer is open.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>Open (no scroll lock)</web-ui-button>

      <web-ui-drawer
        open={open}
        noScrollLock
        heading="Background still scrolls"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p>After opening, try scrolling the background page: no-scroll-lock does not rewrite page scrolling.</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">Open (no scroll lock)</web-ui-button>

  <web-ui-drawer
    :open="open"
    no-scroll-lock
    heading="Background still scrolls"
    @open-change="open = $event.detail.open"
  >
    <p>After opening, try scrolling the background page: no-scroll-lock does not rewrite page scrolling.</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### Page shift

Enable `page-shift` to push the background page away from the drawer's entering edge while it is open.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>Open (page shifts)</web-ui-button>

      <web-ui-drawer
        open={open}
        pageShift
        heading="The page shifts for the drawer"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p>
          Opening shifts the background page by a distance and it returns when the drawer closes; dragging this panel
          leaves the page in place.
        </p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">Open (page shifts)</web-ui-button>

  <web-ui-drawer
    :open="open"
    page-shift
    heading="The page shifts for the drawer"
    @open-change="open = $event.detail.open"
  >
    <p>
      Opening shifts the background page by a distance and it returns when the drawer closes; dragging this panel leaves
      the page in place.
    </p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### Nested page shift

When nested drawers enable `page-shift`, each open layer adds a diminishing offset and recalculates when any layer closes.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [openLayers, setOpenLayers] = useState([false, false, false, false])
  const setLayer = (index: number, open: boolean) =>
    setOpenLayers(previous => previous.map((value, i) => (i === index ? open : value)))

  return (
    <>
      <web-ui-button onClick={() => setLayer(0, true)}>Open layer 1</web-ui-button>

      <web-ui-drawer
        open={openLayers[0]}
        pageShift
        heading="Layer 1"
        onopen-change={event => {
          if (event.target === event.currentTarget) setLayer(0, event.detail.open)
        }}
      >
        <p>Layer 1 shifts the most, and each layer after it shifts less.</p>
        <web-ui-button slot="footer" variant="secondary" full onClick={() => setLayer(1, true)}>
          Open layer 2
        </web-ui-button>

        <web-ui-drawer
          open={openLayers[1]}
          pageShift
          heading="Layer 2"
          onopen-change={event => {
            if (event.target === event.currentTarget) setLayer(1, event.detail.open)
          }}
        >
          <p>Each layer adds its own offset; closing a middle layer recalculates the layers behind it.</p>
          <web-ui-button slot="footer" variant="secondary" full onClick={() => setLayer(2, true)}>
            Open layer 3
          </web-ui-button>

          <web-ui-drawer
            open={openLayers[2]}
            pageShift
            heading="Layer 3"
            onopen-change={event => {
              if (event.target === event.currentTarget) setLayer(2, event.detail.open)
            }}
          >
            <p>Layer 3 shifts less; with more layers the total quickly levels off.</p>
            <web-ui-button slot="footer" variant="secondary" full onClick={() => setLayer(3, true)}>
              Open layer 4
            </web-ui-button>

            <web-ui-drawer
              open={openLayers[3]}
              pageShift
              heading="Layer 4"
              onopen-change={event => {
                if (event.target === event.currentTarget) setLayer(3, event.detail.open)
              }}
            >
              <p>Layer 4 shifts the least.</p>
            </web-ui-drawer>
          </web-ui-drawer>
        </web-ui-drawer>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="setLayer(0, true)">Open layer 1</web-ui-button>

  <web-ui-drawer
    :open="openLayers[0]"
    page-shift
    heading="Layer 1"
    @open-change="event => event.target === event.currentTarget && setLayer(0, event.detail.open)"
  >
    <p>Layer 1 shifts the most, and each layer after it shifts less.</p>
    <web-ui-button slot="footer" variant="secondary" full @click="setLayer(1, true)">Open layer 2</web-ui-button>

    <web-ui-drawer
      :open="openLayers[1]"
      page-shift
      heading="Layer 2"
      @open-change="event => event.target === event.currentTarget && setLayer(1, event.detail.open)"
    >
      <p>Each layer adds its own offset; closing a middle layer recalculates the layers behind it.</p>
      <web-ui-button slot="footer" variant="secondary" full @click="setLayer(2, true)">Open layer 3</web-ui-button>

      <web-ui-drawer
        :open="openLayers[2]"
        page-shift
        heading="Layer 3"
        @open-change="event => event.target === event.currentTarget && setLayer(2, event.detail.open)"
      >
        <p>Layer 3 shifts less; with more layers the total quickly levels off.</p>
        <web-ui-button slot="footer" variant="secondary" full @click="setLayer(3, true)">Open layer 4</web-ui-button>

        <web-ui-drawer
          :open="openLayers[3]"
          page-shift
          heading="Layer 4"
          @open-change="event => event.target === event.currentTarget && setLayer(3, event.detail.open)"
        >
          <p>Layer 4 shifts the least.</p>
        </web-ui-drawer>
      </web-ui-drawer>
    </web-ui-drawer>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const openLayers = ref([false, false, false, false])
const setLayer = (index: number, open: boolean) => {
  openLayers.value[index] = open
}
</script>
```

### Sibling page shift

DOM-sibling drawers with `page-shift` automatically stack and shift by opening order just like nested drawers.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [first, setFirst] = useState(false)
  const [second, setSecond] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setFirst(true)}>Open layer 1</web-ui-button>

      <web-ui-drawer open={first} pageShift heading="Layer 1" onopen-change={event => setFirst(event.detail.open)}>
        <p>Sibling drawers auto-nest by opening order: the first shifts the most and the next one shifts less.</p>
        <web-ui-button slot="footer" variant="secondary" full onClick={() => setSecond(true)}>
          Open sibling layer 2
        </web-ui-button>
      </web-ui-drawer>

      <web-ui-drawer open={second} pageShift heading="Layer 2" onopen-change={event => setSecond(event.detail.open)}>
        <p>
          This layer is a sibling of the previous one, yet it nests behind it visually and adds another offset; closing
          it falls back to the previous layer's position.
        </p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="first = true">Open layer 1</web-ui-button>

  <web-ui-drawer :open="first" page-shift heading="Layer 1" @open-change="first = $event.detail.open">
    <p>Sibling drawers auto-nest by opening order: the first shifts the most and the next one shifts less.</p>
    <web-ui-button slot="footer" variant="secondary" full @click="second = true">Open sibling layer 2</web-ui-button>
  </web-ui-drawer>

  <web-ui-drawer :open="second" page-shift heading="Layer 2" @open-change="second = $event.detail.open">
    <p>
      This layer is a sibling of the previous one, yet it nests behind it visually and adds another offset; closing it
      falls back to the previous layer's position.
    </p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const first = ref(false)
const second = ref(false)
</script>
```

### Backdrop click

Set `no-backdrop-close` to prevent backdrop clicks from closing the drawer while keeping Escape and explicit buttons active.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>Open (backdrop does not close)</web-ui-button>

      <web-ui-drawer
        open={open}
        noBackdropClose
        heading="Backdrop does not close"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p>Clicking the backdrop does not close it; exit with the footer button or Escape.</p>
        <web-ui-button slot="footer" variant="secondary" full onClick={() => setOpen(false)}>
          Close
        </web-ui-button>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">Open (backdrop does not close)</web-ui-button>

  <web-ui-drawer
    :open="open"
    no-backdrop-close
    heading="Backdrop does not close"
    @open-change="open = $event.detail.open"
  >
    <p>Clicking the backdrop does not close it; exit with the footer button or Escape.</p>
    <web-ui-button slot="footer" variant="secondary" full @click="open = false">Close</web-ui-button>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### Controlled closing

Enable `controlled` so close gestures only emit `open-change(false)` and the drawer closes only when your app updates `open`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [rejected, setRejected] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>Open controlled drawer</web-ui-button>

      <web-ui-drawer
        open={open}
        controlled
        heading="Controlled closing"
        onopen-change={event => {
          if (event.detail.open) {
            setRejected(false)
            setOpen(true)
            return
          }
          // Not writing open back: the drawer springs back to the open position, so your app can reject this close.
          setRejected(true)
        }}
      >
        <p>Pressing Escape, clicking the backdrop, or using the close button only emits a close request.</p>
        {rejected ? <p className="text-(--wui-color-danger)">Close request rejected; confirm first.</p> : null}
        <web-ui-button
          slot="footer"
          variant="secondary"
          full
          onClick={() => {
            setRejected(false)
            setOpen(false)
          }}
        >
          Confirm close
        </web-ui-button>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">Open controlled drawer</web-ui-button>

  <web-ui-drawer :open="open" controlled heading="Controlled closing" @open-change="onOpenChange">
    <p>Pressing Escape, clicking the backdrop, or using the close button only emits a close request.</p>
    <p v-if="rejected" class="text-(--wui-color-danger)">Close request rejected; confirm first.</p>
    <web-ui-button slot="footer" variant="secondary" full @click="close">Confirm close</web-ui-button>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
const rejected = ref(false)

function onOpenChange(event: CustomEvent<{ open: boolean }>) {
  if (event.detail.open) {
    rejected.value = false
    open.value = true
    return
  }
  // Not writing open back: the drawer springs back to the open position, so your app can reject this close.
  rejected.value = true
}

function close() {
  rejected.value = false
  open.value = false
}
</script>
```

### Headless

Use `headless` to keep overlay behavior without built-in surface chrome, supplying your own styling and `aria-dialog-label`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>Open headless drawer</web-ui-button>

      <web-ui-drawer
        open={open}
        placement="left"
        headless
        ref={element => {
          if (element) element.ariaDialogLabel = 'Custom panel'
        }}
        onopen-change={event => setOpen(event.detail.open)}
      >
        <div className="box-border h-full w-[min(320px,100vw)] rounded-r-2xl bg-(--wui-color-surface-overlay) p-6 text-(--wui-color-text)">
          <h2 className="m-0 mb-2 text-xl">Custom panel</h2>
          <p className="m-0 text-(--wui-color-text-secondary)">
            headless provides only overlay behavior; the content, background, and radius are all decided here.
          </p>
        </div>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">Open headless drawer</web-ui-button>

  <web-ui-drawer
    :open="open"
    placement="left"
    headless
    aria-dialog-label="Custom panel"
    @open-change="open = $event.detail.open"
  >
    <div
      class="box-border h-full w-[min(320px,100vw)] rounded-r-2xl bg-(--wui-color-surface-overlay) p-6 text-(--wui-color-text)"
    >
      <h2 class="m-0 mb-2 text-xl">Custom panel</h2>
      <p class="m-0 text-(--wui-color-text-secondary)">
        headless provides only overlay behavior; the content, background, and radius are all decided here.
      </p>
    </div>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### Drag to close

Combine `draggable`, `drag-handle-only`, and `fullable` to support drag-to-close, handle-restricted dragging, and drag-to-full expansion.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [rightOpen, setRightOpen] = useState(false)
  const [bottomOpen, setBottomOpen] = useState(false)
  const [fullOpen, setFullOpen] = useState(false)
  const [handleOnlyOpen, setHandleOnlyOpen] = useState(false)

  return (
    <>
      <div className="flex flex-wrap gap-3">
        <web-ui-button onClick={() => setRightOpen(true)}>Drag-close on the right</web-ui-button>
        <web-ui-button onClick={() => setBottomOpen(true)}>Drag-close at the bottom</web-ui-button>
        <web-ui-button onClick={() => setFullOpen(true)}>Drag-to-full on the right</web-ui-button>
        <web-ui-button onClick={() => setHandleOnlyOpen(true)}>Handle-only drag</web-ui-button>
      </div>

      <web-ui-drawer
        open={rightOpen}
        draggable
        heading="Drag right to close"
        onopen-change={event => setRightOpen(event.detail.open)}
      >
        <p>Hold the gray pill on the left edge and drag it past the threshold to the right, or fling it, to close.</p>
      </web-ui-drawer>

      <web-ui-drawer
        open={bottomOpen}
        placement="bottom"
        draggable
        heading="Drag down to close"
        onopen-change={event => setBottomOpen(event.detail.open)}
      >
        <p>Hold the gray pill on the top edge and drag it past the threshold downward, or fling it, to close.</p>
      </web-ui-drawer>

      <web-ui-drawer
        open={fullOpen}
        draggable
        fullable
        heading="Drag right to go full"
        onopen-change={event => setFullOpen(event.detail.open)}
      >
        <p>
          Hold the gray pill on the left edge and drag it outward (to the left) past the travel threshold to snap full;
          pulling back past the restore threshold restores the original size and commits that gesture to leaving full.
          Release leaves it there; start another drag past the close threshold, or flick inward, to close.
        </p>
      </web-ui-drawer>

      <web-ui-drawer
        open={handleOnlyOpen}
        draggable
        drag-handle-only
        heading="Drag from handle only"
        onopen-change={event => setHandleOnlyOpen(event.detail.open)}
      >
        <p>
          Only the area around the gray pill on the left edge starts dragging; the rest of the inner edge stays
          unobstructed for edge-aligned controls.
        </p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-3">
    <web-ui-button @click="rightOpen = true">Drag-close on the right</web-ui-button>
    <web-ui-button @click="bottomOpen = true">Drag-close at the bottom</web-ui-button>
    <web-ui-button @click="fullOpen = true">Drag-to-full on the right</web-ui-button>
    <web-ui-button @click="handleOnlyOpen = true">Handle-only drag</web-ui-button>
  </div>

  <web-ui-drawer
    :open="rightOpen"
    draggable
    heading="Drag right to close"
    @open-change="rightOpen = $event.detail.open"
  >
    <p>Hold the gray pill on the left edge and drag it past the threshold to the right, or fling it, to close.</p>
  </web-ui-drawer>

  <web-ui-drawer
    :open="bottomOpen"
    placement="bottom"
    draggable
    heading="Drag down to close"
    @open-change="bottomOpen = $event.detail.open"
  >
    <p>Hold the gray pill on the top edge and drag it past the threshold downward, or fling it, to close.</p>
  </web-ui-drawer>

  <web-ui-drawer
    :open="fullOpen"
    draggable
    fullable
    heading="Drag right to go full"
    @open-change="fullOpen = $event.detail.open"
  >
    <p>
      Hold the gray pill on the left edge and drag it outward (to the left) past the travel threshold to snap full;
      pulling back past the restore threshold restores the original size and commits that gesture to leaving full.
      Release leaves it there; start another drag past the close threshold, or flick inward, to close.
    </p>
  </web-ui-drawer>

  <web-ui-drawer
    :open="handleOnlyOpen"
    draggable
    drag-handle-only
    heading="Drag from handle only"
    @open-change="handleOnlyOpen = $event.detail.open"
  >
    <p>
      Only the area around the gray pill on the left edge starts dragging; the rest of the inner edge stays unobstructed
      for edge-aligned controls.
    </p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const rightOpen = ref(false)
const bottomOpen = ref(false)
const fullOpen = ref(false)
const handleOnlyOpen = ref(false)
</script>
```

### Nested stacking

Nesting drawers stacks them automatically with receding lower layers, even when widths differ or `draggable`/`fullable` are enabled.

```tsx
import type { CSSProperties } from 'react'
import { useState } from 'react'

const titles = ['Overview', 'Details', 'Settings', 'Confirm']
const widths = ['300px', '280px', '240px', '320px']

export default function Demo() {
  const [levels, setLevels] = useState([false, false, false, false])

  function openLevel(index: number) {
    setLevels(current => current.map((value, i) => (i < index ? value : i === index)))
  }

  function closeLevel(index: number) {
    setLevels(current => current.map((value, i) => (i < index ? value : false)))
  }

  return (
    <>
      <web-ui-button onClick={() => openLevel(0)}>Open four nested layers</web-ui-button>

      <web-ui-drawer
        open={levels[0]}
        heading={`${titles[0]} (300px)`}
        closable
        draggable
        fullable
        style={{ '--wui-drawer-width': widths[0] } as CSSProperties}
        onopen-change={event => {
          if (event.target === event.currentTarget && !event.detail.open) closeLevel(0)
        }}
      >
        <p>
          Layer 1 (draggable & fullable). After the next layer opens, this layer scales down and exposes its left edge.
        </p>
        <web-ui-button slot="footer" variant="secondary" full onClick={() => openLevel(1)}>
          Open layer 2
        </web-ui-button>

        <web-ui-drawer
          open={levels[1]}
          heading={`${titles[1]} (280px)`}
          closable
          draggable
          fullable
          style={{ '--wui-drawer-width': widths[1] } as CSSProperties}
          onopen-change={event => {
            if (event.target === event.currentTarget && !event.detail.open) closeLevel(1)
          }}
        >
          <p>
            Layer 2 (draggable & fullable). This layer is wider than the one above, so the stacking position compensates
            automatically.
          </p>
          <web-ui-button slot="footer" variant="secondary" full onClick={() => openLevel(2)}>
            Open layer 3
          </web-ui-button>

          <web-ui-drawer
            open={levels[2]}
            heading={`${titles[2]} (240px)`}
            closable
            draggable
            fullable
            style={{ '--wui-drawer-width': widths[2] } as CSSProperties}
            onopen-change={event => {
              if (event.target === event.currentTarget && !event.detail.open) closeLevel(2)
            }}
          >
            <p>
              Layer 3 (draggable & fullable). When a wider layer stacks on a narrower one, the left edge stays visible.
            </p>
            <web-ui-button slot="footer" variant="secondary" full onClick={() => openLevel(3)}>
              Open layer 4
            </web-ui-button>

            <web-ui-drawer
              open={levels[3]}
              heading={`${titles[3]} (320px, top layer)`}
              closable
              draggable
              fullable
              style={{ '--wui-drawer-width': widths[3] } as CSSProperties}
              onopen-change={event => {
                if (event.target === event.currentTarget && !event.detail.open) closeLevel(3)
              }}
            >
              <p>Layer 4, the topmost (draggable & fullable). Closing it restores each layer to its original size.</p>
            </web-ui-drawer>
          </web-ui-drawer>
        </web-ui-drawer>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="openLevel(0)">Open four nested layers</web-ui-button>

  <web-ui-drawer
    :open="levels[0]"
    :heading="`${titles[0]} (300px)`"
    closable
    draggable
    fullable
    :style="{ '--wui-drawer-width': widths[0] }"
    @open-change="event => event.target === event.currentTarget && !event.detail.open && closeLevel(0)"
  >
    <p>Layer 1 (draggable & fullable). After the next layer opens, this layer scales down and exposes its left edge.</p>
    <web-ui-button slot="footer" variant="secondary" full @click="openLevel(1)">Open layer 2</web-ui-button>

    <web-ui-drawer
      :open="levels[1]"
      :heading="`${titles[1]} (280px)`"
      closable
      draggable
      fullable
      :style="{ '--wui-drawer-width': widths[1] }"
      @open-change="event => event.target === event.currentTarget && !event.detail.open && closeLevel(1)"
    >
      <p>
        Layer 2 (draggable & fullable). This layer is wider than the one above, so the stacking position compensates
        automatically.
      </p>
      <web-ui-button slot="footer" variant="secondary" full @click="openLevel(2)">Open layer 3</web-ui-button>

      <web-ui-drawer
        :open="levels[2]"
        :heading="`${titles[2]} (240px)`"
        closable
        draggable
        fullable
        :style="{ '--wui-drawer-width': widths[2] }"
        @open-change="event => event.target === event.currentTarget && !event.detail.open && closeLevel(2)"
      >
        <p>Layer 3 (draggable & fullable). When a wider layer stacks on a narrower one, the left edge stays visible.</p>
        <web-ui-button slot="footer" variant="secondary" full @click="openLevel(3)">Open layer 4</web-ui-button>

        <web-ui-drawer
          :open="levels[3]"
          :heading="`${titles[3]} (320px, top layer)`"
          closable
          draggable
          fullable
          :style="{ '--wui-drawer-width': widths[3] }"
          @open-change="event => event.target === event.currentTarget && !event.detail.open && closeLevel(3)"
        >
          <p>Layer 4, the topmost (draggable & fullable). Closing it restores each layer to its original size.</p>
        </web-ui-drawer>
      </web-ui-drawer>
    </web-ui-drawer>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const titles = ['Overview', 'Details', 'Settings', 'Confirm']
const widths = ['300px', '280px', '240px', '320px']

const levels = ref([false, false, false, false])

function openLevel(index: number) {
  levels.value = levels.value.map((value, i) => (i < index ? value : i === index))
}

function closeLevel(index: number) {
  levels.value = levels.value.map((value, i) => (i < index ? value : false))
}
</script>
```

### Sibling stacking

Sibling drawers stack by opening order and rearrange automatically when closed in any sequence.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState([false, false, false])

  function setAt(index: number, value: boolean) {
    setOpen(current => current.map((item, i) => (i === index ? value : item)))
  }

  return (
    <>
      <web-ui-button onClick={() => setAt(0, true)}>Open drawer 1</web-ui-button>

      {open.map((value, index) => (
        <web-ui-drawer
          key={index}
          open={value}
          heading={`Sibling drawer ${index + 1}`}
          closable
          onopen-change={event => setAt(index, event.detail.open)}
        >
          <p>
            Sibling drawer {index + 1}.
            {index < open.length - 1
              ? ' Open the next drawer from the footer.'
              : ' Close to see the remaining layers rearrange.'}
          </p>
          {index < open.length - 1 && (
            <web-ui-button slot="footer" variant="secondary" full onClick={() => setAt(index + 1, true)}>
              Open drawer {index + 2}
            </web-ui-button>
          )}
        </web-ui-drawer>
      ))}
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open[0] = true">Open drawer 1</web-ui-button>

  <web-ui-drawer
    v-for="(value, index) in open"
    :key="index"
    :open="value"
    :heading="`Sibling drawer ${index + 1}`"
    closable
    @open-change="open[index] = $event.detail.open"
  >
    <p>
      Sibling drawer {{ index + 1 }}.
      {{
        index < open.length - 1
          ? 'Open the next drawer from the footer.'
          : 'Close to see the remaining layers rearrange.'
      }}
    </p>
    <web-ui-button
      v-if="index < open.length - 1"
      slot="footer"
      variant="secondary"
      full
      @click="open[index + 1] = true"
    >
      Open drawer {{ index + 2 }}
    </web-ui-button>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref([false, false, false])
</script>
```

### CSS variables

Override `--wui-drawer-bg`, `--wui-drawer-radius`, and `--wui-drawer-inset` (set to `0` for edge-to-edge) to customize the surface.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>Open edge-to-edge white drawer</web-ui-button>

      <web-ui-drawer
        open={open}
        heading="Edge-to-edge white drawer"
        closable
        className="[--wui-drawer-bg:#fff] [--wui-drawer-radius:0] [--wui-drawer-inset:0] [--wui-color-text:#262626] [--wui-color-surface-control:#e5e5e5]"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p className="text-neutral-800">
          The background, radius, and viewport inset are all controlled by CSS variables.
        </p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">Open edge-to-edge white drawer</web-ui-button>

  <web-ui-drawer
    :open="open"
    heading="Edge-to-edge white drawer"
    closable
    class="[--wui-drawer-bg:#fff] [--wui-drawer-radius:0] [--wui-drawer-inset:0] [--wui-color-text:#262626] [--wui-color-surface-control:#e5e5e5]"
    @open-change="open = $event.detail.open"
  >
    <p class="text-neutral-800">The background, radius, and viewport inset are all controlled by CSS variables.</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### Custom close button size

Use `--wui-drawer-close-size` (default `26px`) to scale the built-in close button and its icon proportionally.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>Open</web-ui-button>
      <web-ui-drawer
        closable
        open={open}
        heading="Example"
        style={{ '--wui-drawer-close-size': '34px' }}
        onopen-change={event => setOpen(event.detail.open)}
      >
        Example
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">Open</web-ui-button>
  <web-ui-drawer
    closable
    :open="open"
    heading="Example"
    style="--wui-drawer-close-size: 34px"
    @open-change="open = $event.detail.open"
  >
    Example
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'
const open = ref(false)
</script>
```

## API

### Props

| Name                | Description                                                                                                                                                                                                                                                                                    | Type              | Default   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | --------- |
| `open`              | Drawer visibility.                                                                                                                                                                                                                                                                             | `boolean`         | `false`   |
| `no-scroll-lock`    | Does not lock page scrolling while open.                                                                                                                                                                                                                                                       | `boolean`         | `false`   |
| `no-escape-close`   | Prevents closing with the Escape key (and the native `cancel` request). The backdrop, close button, and drag-to-close are unaffected.                                                                                                                                                          | `boolean`         | `false`   |
| `no-backdrop-close` | Prevents closing on a backdrop click.                                                                                                                                                                                                                                                          | `boolean`         | `false`   |
| `controlled`        | User-initiated closing only requests `open=false`, written back by your app.                                                                                                                                                                                                                   | `boolean`         | `false`   |
| `placement`         | Slide-in direction: `right` (default), `left`, `top`, `bottom`.                                                                                                                                                                                                                                | `DrawerPlacement` | `'right'` |
| `heading`           | Heading text, the fallback when the `header` slot is empty.                                                                                                                                                                                                                                    | `string`          | `''`      |
| `closable`          | Shows the built-in close button.                                                                                                                                                                                                                                                               | `boolean`         | `false`   |
| `headless`          | Keeps only overlay behavior; the default slot renders no built-in drawer UI.                                                                                                                                                                                                                   | `boolean`         | `false`   |
| `aria-dialog-label` | Accessible name of the native dialog; required under `headless`. `dialog-label` also works.                                                                                                                                                                                                    | `string`          | `''`      |
| `aria-close-label`  | Accessible name of the built-in close button; falls back to the built-in English copy (`Close`).                                                                                                                                                                                               | `string`          | `''`      |
| `draggable`         | Shows a drag bar on the inner edge of the drawer and enables the drag-to-close gesture.                                                                                                                                                                                                        | `boolean`         | `false`   |
| `drag-handle-only`  | Restricts the drag hit area (along with the grab cursor and pill highlight) to the area around the handle pill instead of the full inner edge (requires `draggable`).                                                                                                                          | `boolean`         | `false`   |
| `fullable`          | Drag-to-full (requires `draggable`): dragging outward past the travel threshold or a quick outward flick snaps the drawer to a viewport-filling form; a return drag past the restore threshold stops at the original size for that gesture, and only a new gesture can close or go full again. | `boolean`         | `false`   |
| `page-shift`        | While open, the background page moves toward the drawer's entering direction. The opening order sets layer order and offset, with the same rule for nested and sibling layers; closing any layer recalculates the rest. Inert under reduced motion.                                            | `boolean`         | `false`   |

### Events

| Name          | Description                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------- |
| `open-change` | User requests opening or closing; `detail.open` is the target state. In controlled mode your app writes `open` back. |

### Slots

| Name      | Description         |
| --------- | ------------------- |
| `default` | Body content.       |
| `header`  | Top title area.     |
| `footer`  | Bottom action area. |

### Methods

| Name      | Description                                     |
| --------- | ----------------------------------------------- |
| `show()`  | Opens the drawer; a no-op when already open.    |
| `close()` | Closes the drawer; a no-op when already closed. |

### CSS Custom Properties

| Name                              | Description                                                                                                                                                                                                                                                                      | Default                                             |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `--wui-drawer-width`              | Drawer width                                                                                                                                                                                                                                                                     | `320px`                                             |
| `--wui-drawer-height`             | Drawer height (top / bottom)                                                                                                                                                                                                                                                     | `300px`                                             |
| `--wui-drawer-bg`                 | Drawer background color                                                                                                                                                                                                                                                          | `var(--wui-color-surface-overlay)`                  |
| `--wui-drawer-radius`             | Floating card radius (non-headless)                                                                                                                                                                                                                                              | `var(--wui-radius-overlay, 28px)`                   |
| `--wui-drawer-inset`              | Floating card viewport inset (non-headless); set to `0` for edge-to-edge geometry                                                                                                                                                                                                | `8px`                                               |
| `--wui-drawer-inset-top`          | Top inset of a left floating drawer                                                                                                                                                                                                                                              | `--wui-drawer-inset`                                |
| `--wui-drawer-inset-left`         | Left inset of a left floating drawer                                                                                                                                                                                                                                             | `--wui-drawer-inset`                                |
| `--wui-drawer-inset-bottom`       | Bottom inset of a left floating drawer                                                                                                                                                                                                                                           | `--wui-drawer-inset`                                |
| `--wui-drawer-nested-peek-base`   | Exposed-edge base `A` for nested stacking (`28.8px` when `width <= 640px`); the total stack width grows as `A · ln(n)`, so a single layer never moves and each additional layer adds a smaller exposed edge. Set to `0` to disable the exposed edge. See the notes above         | `43.2px`                                            |
| `--wui-drawer-overlay-bg`         | Backdrop background color, taken from `--wui-color-backdrop`                                                                                                                                                                                                                     | `rgb(0 0 0 / 0.12)` light, `rgb(0 0 0 / 0.48)` dark |
| `--wui-drawer-drag-zone-size`     | Thickness of the drag zone that hit-tests drag-to-close (draggable)                                                                                                                                                                                                              | `20px`                                              |
| `--wui-drawer-drag-zone-inset`    | Gap between the drag zone and the section it makes way for (the header when `placement=bottom` / the footer when `placement=top`); 0 when that section does not exist                                                                                                            | `var(--wui-space-1, 4px)`                           |
| `--wui-drawer-drag-bar-thickness` | Drag bar pill thickness (short axis)                                                                                                                                                                                                                                             | `4px`                                               |
| `--wui-drawer-drag-bar-length`    | Drag bar pill length (along the drawer edge)                                                                                                                                                                                                                                     | `56px`                                              |
| `--wui-drawer-drag-handle-pad`    | Extra hit-area padding added to each end of the drag bar pill when `drag-handle-only` is enabled                                                                                                                                                                                 | `8px`                                               |
| `--wui-drawer-drag-edge-size`     | Thickness of the grabbable edge (top and bottom placements only). The hit area includes the pill's outer edge, so the drag area always covers the pill; the default matches `--wui-drawer-drag-zone-size`, so the drag bar is never harder to press than the drag area beside it | `20px`                                              |
| `--wui-drawer-header-padding`     | Header area padding                                                                                                                                                                                                                                                              | `16px 20px`                                         |
| `--wui-drawer-close-top`          | Offset of the built-in close button from the top of the header                                                                                                                                                                                                                   | `16px`                                              |
| `--wui-drawer-close-right`        | Offset of the built-in close button from the right edge of the drawer                                                                                                                                                                                                            | `16px`                                              |
| `--wui-drawer-content-padding`    | Content area padding; the drag bar position is independent of content padding                                                                                                                                                                                                    | `20px`                                              |
| `--wui-drawer-footer-padding`     | Footer area padding                                                                                                                                                                                                                                                              | `16px 20px`                                         |

## FAQ

### How do I bind boolean attributes dynamically in Vue?

In Vue templates, do not bind multi-word boolean attributes (`:no-escape-close="cond"`, `:no-backdrop-close="cond"`, `:drag-handle-only="cond"`) or native-colliding boolean attributes (`:draggable="cond"`) directly—Vue serializes `false` to `="false"`, which HTML boolean attributes treat as `true`. Use DOM property binding (`.noEscapeClose="cond"`, `.noBackdropClose="cond"`, `.dragHandleOnly="cond"`, `.draggable="cond"`) or omit on false (`:no-escape-close="cond || undefined"`).

### How do no-escape-close, controlled, and imperative calls behave?

Programmatic `show()` and `close()` do not dispatch `open-change`. With `no-escape-close`, the drawer still captures the Escape key so it does not fall through to an underlying overlay—useful when a pending action disables cancelling. Under `controlled`, dragging past the close threshold emits `open-change(false)` and waits `120ms` before springing back if `open` is not updated. Backdrop closing responds only to a tap: pressing on the panel or backdrop and releasing elsewhere does not close.

### What should I configure when using page-shift?

`page-shift` moves the whole page (including `position: fixed` elements inside it, without affecting other open dialogs or drawers) and does not overwrite your app's own page `transform` (it can also run alongside `shake()`). The offset updates on viewport resize, stays fixed while dragging the panel, and is disabled under `prefers-reduced-motion` (or `motion="reduced"` on `<web-ui-theme>`). Set a matching background color on `html` so the exposed edge blends in:

```css
html {
  background: var(--wui-color-page, #fff);
}
```

### How do draggable, drag-handle-only, and fullable gestures work?

With `draggable`, dragging past 35% of the drawer size toward the closing edge (or a quick flick) closes it; drag-to-open is not supported. Interactive controls inside the drag zone receive presses normally (custom controls need `role` or `tabindex`), and `drag-handle-only` restricts the drag hit area, grab cursor, and pill highlight to the handle pill so edge-aligned controls stay unobstructed. With `fullable`, dragging outward past the threshold (or double-clicking the handle) snaps the drawer to full viewport size minus `--wui-drawer-inset`; pulling back past the restore threshold returns to the original size and commits that gesture to leaving full (start a new gesture to close or snap full again).

### How do I pass aria-dialog-label in React when using headless?

`headless` requires `aria-dialog-label` (or `dialog-label`) so the native `<dialog>` has an accessible name. In React, assign `element.ariaDialogLabel` via a ref callback so React does not validate the component-specific name as a standard `aria-*` attribute.

### How does drawer handle viewport safe areas?

Non-headless floating drawers automatically offset their edges by `--wui-safe-area-top`, `--wui-safe-area-bottom`, `--wui-safe-area-left`, and `--wui-safe-area-right` (which default to `env(safe-area-inset-*, 0px)`). Set `--wui-safe-area-*: 0px` on the host or an ancestor to disable safe-area spacing when your app already accounts for it. Drawers with `headless` leave all internal padding and safe-area handling to your slotted content.

### How can I customize nested stacking peek distance or light backgrounds?

Override `--wui-drawer-nested-peek-base` (defaults to `43.2px` on desktop and `28.8px` on narrow viewports) on the host or an ancestor to change the exposed edge of stacked drawers, or set it to `0` to disable peeking. When setting `--wui-drawer-bg` to a fixed light color like `#fff`, also override `--wui-color-text` and `--wui-color-surface-control` so the heading and close button stay readable across themes.
