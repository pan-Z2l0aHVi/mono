# Shake

English | [简体中文](./shake.CN.md)

An imperative `shake()` utility imported from `@greypan/web-ui` that briefly shakes an element or the whole page to signal an invalid or blocked action.

## Samples

### Whole page

Calls `shake()` with no arguments to shake the entire page, including `position: fixed` content, without affecting open dialogs or drawers.

```tsx
import { shake } from '@greypan/web-ui'

export default function Demo() {
  return <web-ui-button onClick={() => shake()}>Shake the page</web-ui-button>
}
```

```vue
<template>
  <web-ui-button @click="shake()">Shake the page</web-ui-button>
</template>

<script setup lang="ts">
import { shake } from '@greypan/web-ui'
</script>
```

### One element

Passes `target` to shake only a specific element while leaving the rest of the page still.

```tsx
import { shake } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const cardRef = useRef<HTMLDivElement>(null)

  return (
    <>
      <web-ui-button
        onClick={() => {
          if (cardRef.current) shake({ target: cardRef.current, xDistance: 18 })
        }}
      >
        Shake this card only
      </web-ui-button>
      <div
        ref={cardRef}
        className="mt-3 w-64 rounded-xl border border-(--wui-color-border) bg-(--wui-color-surface) p-3 text-sm"
      >
        Fields that still need attention live here.
      </div>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="shakeCard">Shake this card only</web-ui-button>
  <div ref="card" class="mt-3 w-64 rounded-xl border border-(--wui-color-border) bg-(--wui-color-surface) p-3 text-sm">
    Fields that still need attention live here.
  </div>
</template>

<script setup lang="ts">
import { shake } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const card = useTemplateRef<HTMLDivElement>('card')

function shakeCard() {
  if (card.value) shake({ target: card.value, xDistance: 18 })
}
</script>
```

### Amplitude and duration

Overrides horizontal/vertical amplitude (`xDistance`, `yDistance`) and `duration` per call or via CSS custom properties.

```tsx
import { shake } from '@greypan/web-ui'

export default function Demo() {
  return (
    <>
      <web-ui-button onClick={() => shake({ xDistance: 28, duration: 640 })}>Bigger and slower</web-ui-button>
      <web-ui-button onClick={() => shake({ xDistance: 12, yDistance: 0 })}>Horizontal only</web-ui-button>
      <web-ui-button onClick={() => shake({ xDistance: 0, yDistance: 12 })}>Vertical only</web-ui-button>
      <web-ui-button onClick={() => shake({ xDistance: 0, yDistance: 0 })}>
        Both amplitudes 0: nothing happens
      </web-ui-button>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="shake({ xDistance: 28, duration: 640 })">Bigger and slower</web-ui-button>
  <web-ui-button @click="shake({ xDistance: 12, yDistance: 0 })">Horizontal only</web-ui-button>
  <web-ui-button @click="shake({ xDistance: 0, yDistance: 12 })">Vertical only</web-ui-button>
  <web-ui-button @click="shake({ xDistance: 0, yDistance: 0 })">Both amplitudes 0: nothing happens</web-ui-button>
</template>

<script setup lang="ts">
import { shake } from '@greypan/web-ui'
</script>
```

## API

### Options

`shake(input?)` accepts an `HTMLElement` (equivalent to passing only `target`), an option object, or nothing.

| Name        | Description                                                                                                                                               | Type          | Default                    |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------------------------- |
| `target`    | The element to displace. Shakes the whole page when omitted.                                                                                              | `HTMLElement` | `document.documentElement` |
| `xDistance` | Horizontal peak amplitude in px, i.e. the largest displacement actually swung on the x axis. Reads `--wui-shake-x-distance` from the target when omitted. | `number`      | `12`                       |
| `yDistance` | Vertical amplitude in px, in phase with the horizontal one. Reads `--wui-shake-y-distance` when omitted; defaults to the horizontal amplitude.            | `number`      | `12`                       |
| `duration`  | Total duration in ms. Reads `--wui-shake-duration` from the target's computed style when omitted.                                                         | `number`      | `420`                      |

### Behavior

Both amplitude tokens accept viewport units and `calc()`; percentages do not work and fall back to the default amplitude. The duration accepts both `420ms` and `0.42s`.

Under reduced motion (the system `prefers-reduced-motion`, or the `motion` mode of the enclosing `web-ui-theme`) no displacement is produced and no state is left behind. With a `target` the decision uses that element's nearest theme scope; when shaking the page it uses the page's root theme.

### CSS Custom Properties

| Name                     | Description                                                                                                                             | Default |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `--wui-shake-x-distance` | Horizontal amplitude, i.e. the largest displacement actually swung on the x axis; accepts viewport units and `calc()`, not percentages. | `12px`  |
| `--wui-shake-y-distance` | Vertical amplitude, in phase with the horizontal one; defaults to the horizontal amplitude. Same units as above.                        | `12px`  |
| `--wui-shake-duration`   | Total duration, written as `420ms` or `0.42s`; `0` turns the effect off.                                                                | `420ms` |

## FAQ

### What happens if shake() is called repeatedly or on an element with an existing transform?

Each call keeps only one active animation on the target—calling `shake()` again cancels the previous run and restarts instead of stacking displacement. Any existing `transform` on the target (such as `translate(-50%, -50%)`) is preserved during and after the shake.

### How do single-axis shaking, zero values, and CSS tokens work?

Both axes default to `12px` in phase, producing a straight diagonal motion; set either `xDistance` or `yDistance` to `0` to shake along the other axis only. When both amplitudes are `0` or `duration` is `0`, no animation runs. To configure defaults via CSS tokens (`--wui-shake-x-distance`, `--wui-shake-y-distance`, `--wui-shake-duration`), declare them on any ancestor of `target`, or on `html` / `:root` for whole-page shakes.
