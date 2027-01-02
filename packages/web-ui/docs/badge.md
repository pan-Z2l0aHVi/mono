# Badge

English | [简体中文](./badge.CN.md)

Displays a notification count or status dot overlaid on a corner of the slotted content, or inline when standalone.

## Samples

### Basic

Wrap an element in the default slot with `count` to show a corner badge, and add `show-zero` when `0` should remain visible.

```tsx
import { lucideBell } from '@greypan/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge count={5}>
        <web-ui-button variant="secondary">Messages</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={7}>
        <web-ui-icon icon={lucideBell} size={22}></web-ui-icon>
      </web-ui-badge>

      <web-ui-badge count={0}>
        <web-ui-button variant="secondary">Drafts (count is 0)</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={0} show-zero>
        <web-ui-button variant="secondary">Inbox (show-zero)</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge :count="5">
      <web-ui-button variant="secondary">Messages</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="7">
      <web-ui-icon :icon="lucideBell" :size="22"></web-ui-icon>
    </web-ui-badge>

    <web-ui-badge :count="0">
      <web-ui-button variant="secondary">Drafts (count is 0)</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="0" show-zero>
      <web-ui-button variant="secondary">Inbox (show-zero)</web-ui-button>
    </web-ui-badge>
  </div>
</template>

<script setup lang="ts">
import { lucideBell } from '@greypan/icons'
</script>
```

### Number limit

When `count` exceeds `max` (default `99`), the badge renders `max+`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge count={128}>
        <web-ui-button variant="secondary">Default limit 99</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={10} max={9}>
        <web-ui-button variant="secondary">max is 9</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={99999} max={9999}>
        <web-ui-button variant="secondary">max is 9999</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge :count="128">
      <web-ui-button variant="secondary">Default limit 99</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="10" :max="9">
      <web-ui-button variant="secondary">max is 9</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="99999" :max="9999">
      <web-ui-button variant="secondary">max is 9999</web-ui-button>
    </web-ui-badge>
  </div>
</template>
```

### Dot mode

Set `dot` to render a status dot without a number regardless of `count`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge dot>
        <web-ui-button variant="secondary">New messages</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={5} dot>
        <web-ui-button variant="secondary">dot takes precedence over the number</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={0} dot>
        <web-ui-button variant="secondary">Still drawn when count is 0</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge dot>
      <web-ui-button variant="secondary">New messages</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="5" dot>
      <web-ui-button variant="secondary">dot takes precedence over the number</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="0" dot>
      <web-ui-button variant="secondary">Still drawn when count is 0</web-ui-button>
    </web-ui-badge>
  </div>
</template>
```

### Placement

Use `placement` to anchor the badge to any of the four corners (`top-right` by default).

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge count={1} placement="top-right">
        <web-ui-button variant="secondary">top-right (default)</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={2} placement="top-left">
        <web-ui-button variant="secondary">top-left</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={3} placement="bottom-right">
        <web-ui-button variant="secondary">bottom-right</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={4} placement="bottom-left">
        <web-ui-button variant="secondary">bottom-left</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge :count="1" placement="top-right">
      <web-ui-button variant="secondary">top-right (default)</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="2" placement="top-left">
      <web-ui-button variant="secondary">top-left</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="3" placement="bottom-right">
      <web-ui-button variant="secondary">bottom-right</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="4" placement="bottom-left">
      <web-ui-button variant="secondary">bottom-left</web-ui-button>
    </web-ui-badge>
  </div>
</template>
```

### Offset

Use `offset-x` and `offset-y` to fine-tune the badge position in pixels relative to its anchored corner.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge count={8} offset-x={-4} offset-y={4}>
        <web-ui-button variant="secondary">Number pulled inward</web-ui-button>
      </web-ui-badge>

      <web-ui-badge dot offset-x={-6} offset-y={6}>
        <web-ui-button variant="secondary">The dot takes the offset too</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={8} offset-x={10} offset-y={-10}>
        <web-ui-button variant="secondary">Pushed outward</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge :count="8" :offset-x="-4" :offset-y="4">
      <web-ui-button variant="secondary">Number pulled inward</web-ui-button>
    </web-ui-badge>

    <web-ui-badge dot :offset-x="-6" :offset-y="6">
      <web-ui-button variant="secondary">The dot takes the offset too</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="8" :offset-x="10" :offset-y="-10">
      <web-ui-button variant="secondary">Pushed outward</web-ui-button>
    </web-ui-badge>
  </div>
</template>
```

### Standalone use

Leave the default slot empty to render the badge inline next to text, list items, or tab titles.

```tsx
export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-badge count={3}></web-ui-badge>
      <web-ui-badge count={128}></web-ui-badge>
      <web-ui-badge dot></web-ui-badge>
      <web-ui-badge count={0} show-zero></web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-badge :count="3"></web-ui-badge>
    <web-ui-badge :count="128"></web-ui-badge>
    <web-ui-badge dot></web-ui-badge>
    <web-ui-badge :count="0" show-zero></web-ui-badge>
  </div>
</template>
```

### Hidden

Set `badge-hidden` to suppress the badge while preserving its underlying `count` or `dot` state.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-8">
      <web-ui-badge count={5}>
        <web-ui-button variant="secondary">5 unread</web-ui-button>
      </web-ui-badge>

      <web-ui-badge count={5} badge-hidden>
        <web-ui-button variant="secondary">Same 5, badge hidden</web-ui-button>
      </web-ui-badge>

      <web-ui-badge dot badge-hidden>
        <web-ui-button variant="secondary">dot is hidden too</web-ui-button>
      </web-ui-badge>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-8">
    <web-ui-badge :count="5">
      <web-ui-button variant="secondary">5 unread</web-ui-button>
    </web-ui-badge>

    <web-ui-badge :count="5" badge-hidden>
      <web-ui-button variant="secondary">Same 5, badge hidden</web-ui-button>
    </web-ui-badge>

    <web-ui-badge dot badge-hidden>
      <web-ui-button variant="secondary">dot is hidden too</web-ui-button>
    </web-ui-badge>
  </div>
</template>
```

### Controlled count

Update `count` from application state so the badge automatically caps at `max+` or hides when it reaches `0`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [count, setCount] = useState(3)

  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-badge count={count}>
        <web-ui-button variant="secondary" onClick={() => setCount(value => value + 1)}>
          Inbox
        </web-ui-button>
      </web-ui-badge>

      <web-ui-button onClick={() => setCount(0)}>Clear unread</web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">count={count}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-badge :count="count">
      <web-ui-button variant="secondary" @click="count += 1">Inbox</web-ui-button>
    </web-ui-badge>

    <web-ui-button @click="count = 0">Clear unread</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">count={{ count }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const count = ref(3)
</script>
```

### Custom size

Set `--wui-badge-size` (default `16px`), `--wui-badge-font-size` (default `var(--wui-font-size-caption, 12px)`), and `--wui-badge-font-scale` (default `0.85`) for count badges, and `--wui-badge-dot-size` (default `8px`) for dots.

```tsx
export default function Demo() {
  return (
    <>
      <web-ui-badge
        count={8}
        style={{ '--wui-badge-size': '24px', '--wui-badge-font-size': '14px', '--wui-badge-font-scale': '1' }}
      >
        <web-ui-button>Messages</web-ui-button>
      </web-ui-badge>
      <web-ui-badge dot style={{ '--wui-badge-dot-size': '12px' }}>
        <web-ui-button>Alerts</web-ui-button>
      </web-ui-badge>
    </>
  )
}
```

```vue
<template>
  <web-ui-badge :count="8" style="--wui-badge-size: 24px; --wui-badge-font-size: 14px; --wui-badge-font-scale: 1"
    ><web-ui-button>Messages</web-ui-button></web-ui-badge
  >
  <web-ui-badge dot style="--wui-badge-dot-size: 12px"><web-ui-button>Alerts</web-ui-button></web-ui-badge>
</template>
```

## API

### Props

| Name           | Description                                                                                                                                                                                                | Type                                                           | Default       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------- |
| `count`        | Number to display.                                                                                                                                                                                         | `number`                                                       | `0`           |
| `max`          | Numeric limit; above it `max+` is shown.                                                                                                                                                                   | `number`                                                       | `99`          |
| `dot`          | Dot mode; shows only a dot and no number.                                                                                                                                                                  | `boolean`                                                      | `false`       |
| `show-zero`    | Also shows when `count` is 0.                                                                                                                                                                              | `boolean`                                                      | `false`       |
| `badge-hidden` | Hides the badge entirely.                                                                                                                                                                                  | `boolean`                                                      | `false`       |
| `offset-x`     | Horizontal offset (px).                                                                                                                                                                                    | `number`                                                       | `0`           |
| `offset-y`     | Vertical offset (px).                                                                                                                                                                                      | `number`                                                       | `0`           |
| `aria-label`   | Accessible name of the badge (`role="status"`); once set it applies to all three states (dot / count / show-zero, supports the `{count}` placeholder). Falls back to the built-in English copy when unset. | `string \| null`                                               | `null`        |
| `placement`    | Badge position: `top-right` (default), `top-left`, `bottom-right`, `bottom-left`.                                                                                                                          | `'top-right' \| 'top-left' \| 'bottom-right' \| 'bottom-left'` | `'top-right'` |

### Slots

| Name      | Description                                                        |
| --------- | ------------------------------------------------------------------ |
| `default` | The decorated content; the badge is stacked on one of its corners. |

### CSS Variables

| Name                     | Description                                                                                            | Default                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `--wui-badge-bg`         | Background color of the badge and dot.                                                                 | `var(--wui-color-danger, #dc2626)`   |
| `--wui-badge-size`       | Minimum width and height of a numeric badge.                                                           | `16px`                               |
| `--wui-badge-font-size`  | Font size of a numeric badge.                                                                          | `var(--wui-font-size-caption, 12px)` |
| `--wui-badge-font-scale` | Visual scale factor applied to the numeric text inside the badge (bypasses browser minimum font size). | `0.85`                               |
| `--wui-badge-dot-size`   | Diameter of the badge in `dot` mode.                                                                   | `8px`                                |

## FAQ

### How do badge-hidden, dot, count, and show-zero interact?

Visibility follows a strict priority chain: `badge-hidden` wins first and removes the badge completely; next, `dot` always renders a dot without a number; otherwise the badge renders when `count > 0 || show-zero` and displays `count > max ? 'max+' : count`.

### How are invalid count, max, and placement values handled?

Non-finite or non-numeric values for `count` and `max` fall back to `0` and `99`, while negative values and numbers above `Number.MAX_SAFE_INTEGER` are clamped into range (so `count={-5}` becomes `0` and hides the badge). Any `placement` outside the four supported corners (including an empty string) normalizes back to `top-right` and corrects the host attribute.

### Why does plain text inside the default slot render the badge inline?

Corner positioning checks for element children in the `default` slot, so bare text nodes do not count as slotted content. Wrap text in an element such as `<span>` if you want the badge anchored to its corner.

### How do I customize the badge colors and screen reader announcements?

Badge colors are driven by CSS variables rather than component props: `--wui-badge-bg` for the background (falling back to `--wui-color-danger`), `--wui-color-on-danger` for the text, and `--wui-color-page` for the outline. For accessibility, the badge renders a `role="status"` live region (omitted when `badge-hidden` is set) that defaults to `Unread` for `dot`, `<count> unread messages` for `count > 0`, and `No unread messages` for `show-zero`; set `aria-label` (supporting `{count}`) to override all three states.
