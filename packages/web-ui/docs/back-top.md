# Back Top

English | [简体中文](./back-top.CN.md)

A floating button (`web-ui-back-top`) that appears once scroll distance reaches `threshold` and returns the page or a target container to the top.

## Samples

### Custom scroll container

Assign `scrollTarget` after mount to bind the button to a scrollable container instead of `window`.

```tsx
import type { WebUiBackTop } from '@greypan/web-ui'
import { useEffect, useRef } from 'react'

export default function Demo() {
  const boxRef = useRef<HTMLDivElement>(null)
  const backTopRef = useRef<WebUiBackTop>(null)

  useEffect(() => {
    const box = boxRef.current
    if (box && backTopRef.current) backTopRef.current.scrollTarget = box
  }, [])

  return (
    <div ref={boxRef} className="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
      {Array.from({ length: 20 }, (_, index) => (
        <p key={index} className="m-0 py-1 text-sm">
          Scroll container row {index + 1}
        </p>
      ))}
      <web-ui-back-top ref={backTopRef} threshold={100}></web-ui-back-top>
    </div>
  )
}
```

```vue
<template>
  <div ref="box" class="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
    <p v-for="row in rows" :key="row" class="m-0 py-1 text-sm">{{ row }}</p>
    <web-ui-back-top ref="backTop" :threshold="100"></web-ui-back-top>
  </div>
</template>

<script setup lang="ts">
import type { WebUiBackTop } from '@greypan/web-ui'
import { onMounted, useTemplateRef } from 'vue'

const rows = Array.from({ length: 20 }, (_, index) => `Scroll container row ${index + 1}`)
const box = useTemplateRef<HTMLDivElement>('box')
const backTop = useTemplateRef<WebUiBackTop>('backTop')

onMounted(() => {
  if (box.value && backTop.value) backTop.value.scrollTarget = box.value
})
</script>
```

### Custom content

Place custom content in the `default` slot to replace the built-in up-arrow button.

```tsx
import type { WebUiBackTop } from '@greypan/web-ui'
import { useEffect, useRef } from 'react'

export default function Demo() {
  const boxRef = useRef<HTMLDivElement>(null)
  const backTopRef = useRef<WebUiBackTop>(null)

  useEffect(() => {
    const box = boxRef.current
    if (box && backTopRef.current) backTopRef.current.scrollTarget = box
  }, [])

  return (
    <div ref={boxRef} className="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
      {Array.from({ length: 20 }, (_, index) => (
        <p key={index} className="m-0 py-1 text-sm">
          Scroll container row {index + 1}
        </p>
      ))}
      <web-ui-back-top ref={backTopRef} threshold={100}>
        <web-ui-button variant="primary">Back to top</web-ui-button>
      </web-ui-back-top>
    </div>
  )
}
```

```vue
<template>
  <div ref="box" class="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
    <p v-for="row in rows" :key="row" class="m-0 py-1 text-sm">{{ row }}</p>
    <web-ui-back-top ref="backTop" :threshold="100">
      <web-ui-button variant="primary">Back to top</web-ui-button>
    </web-ui-back-top>
  </div>
</template>

<script setup lang="ts">
import type { WebUiBackTop } from '@greypan/web-ui'
import { onMounted, useTemplateRef } from 'vue'

const rows = Array.from({ length: 20 }, (_, index) => `Scroll container row ${index + 1}`)
const box = useTemplateRef<HTMLDivElement>('box')
const backTop = useTemplateRef<WebUiBackTop>('backTop')

onMounted(() => {
  if (box.value && backTop.value) backTop.value.scrollTarget = box.value
})
</script>
```

### Jump to top immediately

Set `scroll-behavior="auto"` to jump straight to the top without smooth scrolling.

```tsx
import type { WebUiBackTop } from '@greypan/web-ui'
import { useEffect, useRef } from 'react'

export default function Demo() {
  const boxRef = useRef<HTMLDivElement>(null)
  const backTopRef = useRef<WebUiBackTop>(null)

  useEffect(() => {
    const box = boxRef.current
    if (box && backTopRef.current) backTopRef.current.scrollTarget = box
  }, [])

  return (
    <div ref={boxRef} className="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
      {Array.from({ length: 20 }, (_, index) => (
        <p key={index} className="m-0 py-1 text-sm">
          Scroll container row {index + 1}
        </p>
      ))}
      <web-ui-back-top ref={backTopRef} threshold={100} scrollBehavior="auto"></web-ui-back-top>
    </div>
  )
}
```

```vue
<template>
  <div ref="box" class="h-40 w-full overflow-auto rounded-xl border border-(--wui-color-border) p-3">
    <p v-for="row in rows" :key="row" class="m-0 py-1 text-sm">{{ row }}</p>
    <web-ui-back-top ref="backTop" :threshold="100" scroll-behavior="auto"></web-ui-back-top>
  </div>
</template>

<script setup lang="ts">
import type { WebUiBackTop } from '@greypan/web-ui'
import { onMounted, useTemplateRef } from 'vue'

const rows = Array.from({ length: 20 }, (_, index) => `Scroll container row ${index + 1}`)
const box = useTemplateRef<HTMLDivElement>('box')
const backTop = useTemplateRef<WebUiBackTop>('backTop')

onMounted(() => {
  if (box.value && backTop.value) backTop.value.scrollTarget = box.value
})
</script>
```

## API

### Props

| Name              | Description                                                                                                                                                       | Type                    | Default                             |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ----------------------------------- |
| `aria-label`      | Button name. The host value wins; otherwise the accessible name of the slot content, with the default content falling back to the built-in English `Back to top`. | `string`                | `'Back to top'` (English documents) |
| `scroll-behavior` | Scroll behavior: `smooth` (default) or `auto`; when the theme requires reduced motion it scrolls immediately.                                                     | `'smooth' \| 'auto'`    | `'smooth'`                          |
| `visible`         | Current visibility, driven by the scroll position.                                                                                                                | `boolean`               | `false`                             |
| `scrollTarget`    | Scroll container, `window` (default) or an `HTMLElement` (property).                                                                                              | `HTMLElement \| Window` | `window`                            |
| `threshold`       | Scroll threshold (px) at which the button appears.                                                                                                                | `number`                | `200`                               |

### Slots

| Name      | Description            |
| --------- | ---------------------- |
| `default` | Custom button content. |

### Methods

| Name      | Description                                                                          |
| --------- | ------------------------------------------------------------------------------------ |
| `toTop()` | Scrolls back to the top; scrolls immediately when the theme requires reduced motion. |

### CSS Custom Properties

| Name                      | Description                   | Default                           |
| ------------------------- | ----------------------------- | --------------------------------- |
| `--wui-back-top-position` | CSS positioning               | `fixed`                           |
| `--wui-back-top-z-index`  | Layer                         | `var(--wui-layer-auxiliary, 200)` |
| `--wui-back-top-top`      | Top offset (window mode only) | `auto`                            |
| `--wui-back-top-right`    | Right offset                  | `20px`                            |
| `--wui-back-top-bottom`   | Bottom offset                 | `20px`                            |
| `--wui-back-top-left`     | Left offset                   | `auto`                            |

## FAQ

### How do I bind web-ui-back-top to a custom scroll container?

`scrollTarget` is a DOM property rather than an attribute, so assign it after mount via a ref (`useEffect` / `onMounted`). Place `<web-ui-back-top>` inside the scrollable container: it switches to `position: sticky` in the container's bottom corner, using `--wui-back-top-left`, `--wui-back-top-right`, and `--wui-back-top-bottom` (`--wui-back-top-top` only applies in `window` mode). In `window` (`fixed`) mode, viewport offsets automatically add `--wui-safe-area-*` (override `--wui-safe-area-*: 0px` to opt out); container (`sticky`) mode does not add safe-area offsets.

### How does reduced motion affect scrolling?

When the theme is set to `motion="reduced"`, or `motion="system"` with a system preference for reduced motion, clicking, pressing Enter / Space, or calling `toTop()` jumps to the top immediately—even if `scroll-behavior` is `smooth` or the container CSS sets `scroll-behavior: smooth`.

### How should I set aria-label with custom slot content?

The host keeps `role="button"` and triggers `toTop()` on click, Enter, and Space. Its accessible name comes from the host `aria-label` first, then the slot content, falling back to the built-in English `Back to top` for the default icon regardless of document `lang`. Set `aria-label` on the host when custom content has no visible text, or when you need a localized label for the default icon.
