# Button Group

English | [简体中文](./button-group.CN.md)

Groups adjacent `<web-ui-button>` elements onto a shared glass surface with automatic dividers and horizontal or vertical layout.

## Samples

### Horizontal group

Place `<web-ui-button>` elements inside `<web-ui-button-group>` to share a glass base with dividers between adjacent members.

```tsx
export default function Demo() {
  return (
    <web-ui-button-group>
      <web-ui-button variant="secondary">Left</web-ui-button>
      <web-ui-button variant="secondary">Middle</web-ui-button>
      <web-ui-button variant="secondary">Right</web-ui-button>
    </web-ui-button-group>
  )
}
```

```vue
<template>
  <web-ui-button-group>
    <web-ui-button variant="secondary">Left</web-ui-button>
    <web-ui-button variant="secondary">Middle</web-ui-button>
    <web-ui-button variant="secondary">Right</web-ui-button>
  </web-ui-button-group>
</template>
```

### Member content

Members can be icon-only, text-only, or mixed with `prefix`/`suffix` icons at a unified `30px` height.

```tsx
import { lucideChevronLeft, lucideChevronRight } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-5">
      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">icon-only member</span>
        <web-ui-button-group>
          <web-ui-button icon variant="secondary" aria-label="Previous page">
            <web-ui-icon icon={lucideChevronLeft}></web-ui-icon>
          </web-ui-button>
          <web-ui-button icon variant="secondary" aria-label="Next page">
            <web-ui-icon icon={lucideChevronRight}></web-ui-icon>
          </web-ui-button>
        </web-ui-button-group>
      </div>

      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">icon via prefix / suffix</span>
        <web-ui-button-group>
          <web-ui-button variant="secondary">
            <web-ui-icon slot="prefix" icon={lucideChevronLeft}></web-ui-icon>
            Previous
          </web-ui-button>
          <web-ui-button variant="secondary">
            Next
            <web-ui-icon slot="suffix" icon={lucideChevronRight}></web-ui-icon>
          </web-ui-button>
        </web-ui-button-group>
      </div>

      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">Text and icon mixed</span>
        <web-ui-button-group>
          <web-ui-button icon variant="secondary" aria-label="Previous page">
            <web-ui-icon icon={lucideChevronLeft}></web-ui-icon>
          </web-ui-button>
          <web-ui-button variant="secondary">Page 1 / 3</web-ui-button>
          <web-ui-button icon variant="secondary" aria-label="Next page">
            <web-ui-icon icon={lucideChevronRight}></web-ui-icon>
          </web-ui-button>
        </web-ui-button-group>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-5">
    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">icon-only member</span>
      <web-ui-button-group>
        <web-ui-button icon variant="secondary" aria-label="Previous page">
          <web-ui-icon :icon="lucideChevronLeft"></web-ui-icon>
        </web-ui-button>
        <web-ui-button icon variant="secondary" aria-label="Next page">
          <web-ui-icon :icon="lucideChevronRight"></web-ui-icon>
        </web-ui-button>
      </web-ui-button-group>
    </div>

    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">icon via prefix / suffix</span>
      <web-ui-button-group>
        <web-ui-button variant="secondary">
          <web-ui-icon slot="prefix" :icon="lucideChevronLeft"></web-ui-icon>
          Previous
        </web-ui-button>
        <web-ui-button variant="secondary">
          Next
          <web-ui-icon slot="suffix" :icon="lucideChevronRight"></web-ui-icon>
        </web-ui-button>
      </web-ui-button-group>
    </div>

    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">Text and icon mixed</span>
      <web-ui-button-group>
        <web-ui-button icon variant="secondary" aria-label="Previous page">
          <web-ui-icon :icon="lucideChevronLeft"></web-ui-icon>
        </web-ui-button>
        <web-ui-button variant="secondary">Page 1 / 3</web-ui-button>
        <web-ui-button icon variant="secondary" aria-label="Next page">
          <web-ui-icon :icon="lucideChevronRight"></web-ui-icon>
        </web-ui-button>
      </web-ui-button-group>
    </div>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronLeft, lucideChevronRight } from '@greypan/web-ui/icons'
</script>
```

### Vertical group

Set `direction="vertical"` to stack members vertically with horizontal dividers between them.

```tsx
import { lucideMinus, lucidePlus, lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-button-group direction="vertical">
      <web-ui-button icon variant="secondary" aria-label="Zoom in">
        <web-ui-icon icon={lucidePlus}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="secondary" aria-label="Zoom out">
        <web-ui-icon icon={lucideMinus}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="secondary" aria-label="Search">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
    </web-ui-button-group>
  )
}
```

```vue
<template>
  <web-ui-button-group direction="vertical">
    <web-ui-button icon variant="secondary" aria-label="Zoom in">
      <web-ui-icon :icon="lucidePlus"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="secondary" aria-label="Zoom out">
      <web-ui-icon :icon="lucideMinus"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="secondary" aria-label="Search">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
  </web-ui-button-group>
</template>

<script setup lang="ts">
import { lucideMinus, lucidePlus, lucideSearch } from '@greypan/web-ui/icons'
</script>
```

### Member gap

Override `--wui-space-1` on `<web-ui-button-group>` to adjust both the gap between members and the container's inner padding.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-5">
      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">--wui-space-1: 4px (default)</span>
        <web-ui-button-group>
          <web-ui-button variant="secondary">Left</web-ui-button>
          <web-ui-button variant="secondary">Middle</web-ui-button>
          <web-ui-button variant="secondary">Right</web-ui-button>
        </web-ui-button-group>
      </div>

      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">
          --wui-space-1: 12px, the divider does not follow
        </span>
        <web-ui-button-group className="[--wui-space-1:12px]">
          <web-ui-button variant="secondary">Left</web-ui-button>
          <web-ui-button variant="secondary">Middle</web-ui-button>
          <web-ui-button variant="secondary">Right</web-ui-button>
        </web-ui-button-group>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-5">
    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">--wui-space-1: 4px (default)</span>
      <web-ui-button-group>
        <web-ui-button variant="secondary">Left</web-ui-button>
        <web-ui-button variant="secondary">Middle</web-ui-button>
        <web-ui-button variant="secondary">Right</web-ui-button>
      </web-ui-button-group>
    </div>

    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">--wui-space-1: 12px, the divider does not follow</span>
      <web-ui-button-group class="[--wui-space-1:12px]">
        <web-ui-button variant="secondary">Left</web-ui-button>
        <web-ui-button variant="secondary">Middle</web-ui-button>
        <web-ui-button variant="secondary">Right</web-ui-button>
      </web-ui-button-group>
    </div>
  </div>
</template>
```

### Divider

Use `--wui-button-group-divider-length` (default `20px`) to control divider height in horizontal mode or width in vertical mode.

```tsx
import { lucideMinus, lucidePlus } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-5">
      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">Horizontal: 12px divider</span>
        <web-ui-button-group className="[--wui-button-group-divider-length:12px]">
          <web-ui-button variant="secondary">Left</web-ui-button>
          <web-ui-button variant="secondary">Middle</web-ui-button>
          <web-ui-button variant="secondary">Right</web-ui-button>
        </web-ui-button-group>
      </div>

      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">Vertical: the same variable sets the width</span>
        <web-ui-button-group className="[--wui-button-group-divider-length:32px]" direction="vertical">
          <web-ui-button icon variant="secondary" aria-label="Zoom in">
            <web-ui-icon icon={lucidePlus}></web-ui-icon>
          </web-ui-button>
          <web-ui-button icon variant="secondary" aria-label="Zoom out">
            <web-ui-icon icon={lucideMinus}></web-ui-icon>
          </web-ui-button>
        </web-ui-button-group>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-5">
    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">Horizontal: 12px divider</span>
      <web-ui-button-group class="[--wui-button-group-divider-length:12px]">
        <web-ui-button variant="secondary">Left</web-ui-button>
        <web-ui-button variant="secondary">Middle</web-ui-button>
        <web-ui-button variant="secondary">Right</web-ui-button>
      </web-ui-button-group>
    </div>

    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">Vertical: the same variable sets the width</span>
      <web-ui-button-group class="[--wui-button-group-divider-length:32px]" direction="vertical">
        <web-ui-button icon variant="secondary" aria-label="Zoom in">
          <web-ui-icon :icon="lucidePlus"></web-ui-icon>
        </web-ui-button>
        <web-ui-button icon variant="secondary" aria-label="Zoom out">
          <web-ui-icon :icon="lucideMinus"></web-ui-icon>
        </web-ui-button>
      </web-ui-button-group>
    </div>
  </div>
</template>

<script setup lang="ts">
import { lucideMinus, lucidePlus } from '@greypan/web-ui/icons'
</script>
```

### Member events

Member `click` and form actions bubble through `<web-ui-button-group>` unchanged so a single delegated listener can handle the whole group.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [log, setLog] = useState('No clicks yet')

  return (
    <form
      className="flex flex-wrap items-center gap-4"
      onSubmit={event => {
        event.preventDefault()
        setLog('The outer form received submit')
      }}
    >
      <web-ui-input name="note" placeholder="Note"></web-ui-input>
      <web-ui-button-group
        onClick={event => {
          const id = (event.target as HTMLElement).dataset.id
          if (id) setLog(`Clicked ${id}`)
        }}
      >
        <web-ui-button variant="secondary" type="submit" data-id="save">
          Save
        </web-ui-button>
        <web-ui-button variant="secondary" data-id="copy">
          Copy
        </web-ui-button>
        <web-ui-button variant="secondary" loading data-id="pending">
          Pending
        </web-ui-button>
        <web-ui-button variant="danger" disabled data-id="delete">
          Delete
        </web-ui-button>
      </web-ui-button-group>
      <output className="text-sm text-(--wui-color-text-secondary)">{log}</output>
    </form>
  )
}
```

```vue
<template>
  <form class="flex flex-wrap items-center gap-4" @submit="onSubmit">
    <web-ui-input name="note" placeholder="Note"></web-ui-input>
    <web-ui-button-group @click="onGroupClick">
      <web-ui-button variant="secondary" type="submit" data-id="save">Save</web-ui-button>
      <web-ui-button variant="secondary" data-id="copy">Copy</web-ui-button>
      <web-ui-button variant="secondary" loading data-id="pending">Pending</web-ui-button>
      <web-ui-button variant="danger" disabled data-id="delete">Delete</web-ui-button>
    </web-ui-button-group>
    <output class="text-sm text-(--wui-color-text-secondary)">{{ log }}</output>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const log = ref('No clicks yet')

function onGroupClick(event: MouseEvent) {
  const id = (event.target as HTMLElement).dataset.id
  if (id) log.value = `Clicked ${id}`
}

function onSubmit(event: Event) {
  event.preventDefault()
  log.value = 'The outer form received submit'
}
</script>
```

## API

### Props

| Name        | Description                      | Type                         | Default        |
| ----------- | -------------------------------- | ---------------------------- | -------------- |
| `direction` | Layout direction of the members. | `'horizontal' \| 'vertical'` | `'horizontal'` |

### Slots

| Name      | Description                                                                     |
| --------- | ------------------------------------------------------------------------------- |
| `default` | `<web-ui-button>` members of the group; other nodes are projected as usual too. |

### CSS Custom Properties

| Name                                | Description                                                                                                                                    | Default |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `--wui-button-group-divider-length` | Long side of the divider between adjacent members; the short side is always 1px, and it sets the height horizontally and the width vertically. | `20px`  |

## FAQ

### Why is member size ignored and which button variants work best inside a group?

Inside `<web-ui-button-group>`, every member height is unified to `30px` inside the `36px` (`--wui-control-size`) glass container, so a member's own `size` is ignored while grouped. Member backgrounds become transparent with a shared hover/active layer: `secondary`, `ghost`, and `glass` look identical, `danger` keeps its red text, and `primary` only keeps its white text (which is hard to read on light glass), so use `secondary`, `ghost`, or `danger` inside a group.

### How do I disable an entire button group or delegate member click events?

`<web-ui-button-group>` does not manage selection or `disabled` state of its own—wrap the group in `<fieldset disabled>` to disable all members together, or set `disabled` per button. Member `click` events bubble through the group with `event.target` set to the clicked `<web-ui-button>` host, so you can attach a single click listener on the group and identify buttons with `data-*` attributes.

### Why does changing --wui-space-1 shift the divider off-center?

The group uses `--wui-space-1` (default `4px`) for both member gap and inner padding, and overrides must be set on `<web-ui-button-group>` (or inside `<web-ui-theme>`) rather than outside `<web-ui-theme>`. Because the divider position does not scale with `--wui-space-1`, increasing the gap makes the divider sit closer to the preceding button.

### What happens to non-button nodes or invalid direction values?

Non-`<web-ui-button>` nodes in the default slot are still projected, but they are excluded from divider and last-member calculations (which recompute automatically when buttons are added, removed, or reordered). Any `direction` value other than `horizontal` or `vertical` falls back to `horizontal`.
