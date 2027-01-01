# Image Preview

English | [简体中文](./image-preview.CN.md)

An imperative full-viewport image preview launched via `imagePreview()`, returning a handle for paging, zooming, panning, and closing.

## Samples

### Single image

Open a single image with zoom, reset, double-click toggle, and Escape or backdrop closing.

```tsx
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' }
]

export default function Demo() {
  return <web-ui-button onClick={() => imagePreview({ images: IMAGES })}>Open single image</web-ui-button>
}
```

```vue
<template>
  <web-ui-button @click="open">Open single image</web-ui-button>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' }
]

function open() {
  imagePreview({ images: IMAGES })
}
</script>
```

### Multiple images

Pass multiple images to switch with arrow keys and wrap-around `loop` (on by default), while keeping overlay controls hidden unless enabled.

```tsx
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: 'Terracotta desert dunes at sunset' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: 'Coastal mist over calm hills' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: 'Twilight ridge under soft moonlight' }
]

export default function Demo() {
  return <web-ui-button onClick={() => imagePreview({ images: IMAGES })}>Open multiple images</web-ui-button>
}
```

```vue
<template>
  <web-ui-button @click="open">Open multiple images</web-ui-button>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: 'Terracotta desert dunes at sunset' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: 'Coastal mist over calm hills' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: 'Twilight ridge under soft moonlight' }
]

function open() {
  imagePreview({ images: IMAGES })
}
</script>
```

### Display options

Enable `nav`, `toolbar`, `closable`, and `indicator` independently to show the corresponding overlay controls.

```tsx
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: 'Terracotta desert dunes at sunset' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: 'Coastal mist over calm hills' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: 'Twilight ridge under soft moonlight' }
]

export default function Demo() {
  return (
    <web-ui-button
      onClick={() => imagePreview({ images: IMAGES, nav: true, toolbar: true, closable: true, indicator: true })}
    >
      Open preview (all controls)
    </web-ui-button>
  )
}
```

```vue
<template>
  <web-ui-button @click="open">Open preview (all controls)</web-ui-button>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: 'Terracotta desert dunes at sunset' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: 'Coastal mist over calm hills' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: 'Twilight ridge under soft moonlight' }
]

function open() {
  imagePreview({ images: IMAGES, nav: true, toolbar: true, closable: true, indicator: true })
}
</script>
```

### Swipe

Set `swipe: true` to switch between multiple images by dragging horizontally at 1x zoom (zoomed images still pan).

```tsx
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: 'Terracotta desert dunes at sunset' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: 'Coastal mist over calm hills' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: 'Twilight ridge under soft moonlight' }
]

export default function Demo() {
  return (
    <web-ui-button onClick={() => imagePreview({ images: IMAGES, swipe: true, nav: true, indicator: true })}>
      Open and swipe
    </web-ui-button>
  )
}
```

```vue
<template>
  <web-ui-button @click="open">Open and swipe</web-ui-button>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: 'Terracotta desert dunes at sunset' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: 'Coastal mist over calm hills' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: 'Twilight ridge under soft moonlight' }
]

function open() {
  imagePreview({ images: IMAGES, swipe: true, nav: true, indicator: true })
}
</script>
```

### No backdrop close

Set `noBackdropClose: true` to disable closing on backdrop clicks while keeping Escape and the close button active.

```tsx
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: 'Terracotta desert dunes at sunset' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: 'Coastal mist over calm hills' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: 'Twilight ridge under soft moonlight' }
]

export default function Demo() {
  return (
    <web-ui-button onClick={() => imagePreview({ images: IMAGES, noBackdropClose: true, closable: true })}>
      Open (backdrop does not close)
    </web-ui-button>
  )
}
```

```vue
<template>
  <web-ui-button @click="open">Open (backdrop does not close)</web-ui-button>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: 'Terracotta desert dunes at sunset' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: 'Coastal mist over calm hills' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: 'Twilight ridge under soft moonlight' }
]

function open() {
  imagePreview({ images: IMAGES, noBackdropClose: true, closable: true })
}
</script>
```

### Handle

Use the returned handle's methods (`goTo`, `zoomIn`, etc.), read-only state (`index`, `scale`), and `closed` promise to control the preview imperatively.

```tsx
import { imagePreview } from '@greypan/web-ui'
import { useState } from 'react'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: 'Terracotta desert dunes at sunset' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: 'Coastal mist over calm hills' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: 'Twilight ridge under soft moonlight' }
]

export default function Demo() {
  const [status, setStatus] = useState('Not opened yet')

  function open() {
    const preview = imagePreview({ images: IMAGES, toolbar: true })
    // Switching images resets the zoom to 1x, so call goTo before zoomIn.
    preview.goTo(1)
    preview.zoomIn()
    setStatus(`Image ${preview.index + 1} · zoom ${Math.round(preview.scale * 100)}%`)
    void preview.closed.then(() => setStatus('Preview closed'))
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button onClick={open}>Open and go to image 2</web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">{status}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button @click="open">Open and go to image 2</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">{{ status }}</output>
  </div>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'
import { ref } from 'vue'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: 'Alpine dusk mountain silhouette' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: 'Terracotta desert dunes at sunset' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: 'Coastal mist over calm hills' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: 'Twilight ridge under soft moonlight' }
]

const status = ref('Not opened yet')

function open() {
  const preview = imagePreview({ images: IMAGES, toolbar: true })
  // Switching images resets the zoom to 1x, so call goTo before zoomIn.
  preview.goTo(1)
  preview.zoomIn()
  status.value = `Image ${preview.index + 1} · zoom ${Math.round(preview.scale * 100)}%`
  void preview.closed.then(() => {
    status.value = 'Preview closed'
  })
}
</script>
```

## API

### Options

| Name              | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Type                     | Default |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ | ------- |
| `images`          | Image list, at least one item; each item is `{ src, alt?, placeholder?, width?, height? }`. `placeholder` is an optional placeholder (e.g. thumbnail) URL shown with a centered `box` spinner until the full image finishes loading. When both positive finite `width` and `height` (intrinsic pixel dimensions) are provided, the full image renders at `min(natural, stage)` and the placeholder aligns exactly with it; when a `placeholder` is present but valid dimensions are omitted, both the full image and placeholder fit the stage with contain so their render box stays stable across loading. | `ImagePreviewItem[]`     | -       |
| `index`           | Initial image index; clamped to the valid range when out of bounds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `number`                 | `0`     |
| `loop`            | Wrap-around switching between the first and last images.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `boolean`                | `true`  |
| `target`          | Trigger element used to resolve the nearest theme overlay container.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `Element`                | -       |
| `container`       | Explicit mount container; takes precedence over the theme scope.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `HTMLElement`            | -       |
| `nav`             | Shows the previous / next buttons.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `boolean`                | `false` |
| `toolbar`         | Shows the zoom toolbar.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `boolean`                | `false` |
| `closable`        | Shows the close button.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `boolean`                | `false` |
| `indicator`       | Shows the "current / total" indicator.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `boolean`                | `false` |
| `swipe`           | Allows left/right swipe to switch images at 1x.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `boolean`                | `false` |
| `noScrollLock`    | Does not lock page scrolling while open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `boolean`                | `false` |
| `noBackdropClose` | Clicking outside the image does not close.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `boolean`                | `false` |
| `ariaLabels`      | Grouped overrides for the built-in accessible names (imagePreview / close / previous / next / zoom / reset / loading); keys without a value fall back to the built-in English copy.                                                                                                                                                                                                                                                                                                                                                                                                                          | `ImagePreviewAriaLabels` | -       |

### Methods

| Name          | Description                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `next()`      | Switches to the next image; with `loop` on, the last image returns to the first; with it off, nothing happens at the last image.                        |
| `prev()`      | Switches to the previous image; with `loop` on, the first image returns to the last; with it off, nothing happens at the first image.                   |
| `goTo(index)` | Jumps to the given index; with `loop` on it takes the modulo by image count, with it off it clamps to the valid range; the zoom resets after switching. |
| `zoomIn()`    | Zooms in one step (0.5), up to 4.                                                                                                                       |
| `zoomOut()`   | Zooms out one step (0.5), down to 1.                                                                                                                    |
| `resetZoom()` | Resets zoom and pan: back to 1x and centered.                                                                                                           |
| `close()`     | Closes the preview; the handle's `closed` resolves after the exit transition ends.                                                                      |

### Return handle

| Name     | Description                                                     | Type                          |
| -------- | --------------------------------------------------------------- | ----------------------------- |
| `index`  | Current index; keeps the last value after closing               | `number`                      |
| `scale`  | Current zoom factor, in the range `[1, 4]`                      | `number`                      |
| `images` | Normalized image list                                           | `readonly ImagePreviewItem[]` |
| `closed` | Resolves after the exit transition ends and the host is removed | `Promise<void>`               |

### CSS Custom Properties

| Name                                | Description                                             | Default                                                      |
| ----------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------ |
| `--wui-image-preview-overlay-bg`    | Full-viewport backdrop background color (follows theme) | `color-mix(in srgb, var(--wui-color-page) 88%, transparent)` |
| `--wui-image-preview-backdrop-blur` | Backdrop blur radius                                    | `18px`                                                       |
| `--wui-image-preview-edge-gap`      | Visible distance from the controls to the viewport edge | `20px`                                                       |
| `--wui-duration-swipe-settle`       | Transition duration for the carousel sliding in / back  | `220ms`                                                      |
| `--wui-ease-swipe`                  | Easing curve for the carousel sliding in / back         | `cubic-bezier(0.32, 0.72, 0, 1)`                             |

## FAQ

### How do I mount the preview in a specific theme scope or container?

Without `container`, `imagePreview()` mounts into the root `<web-ui-theme>` overlay container (or a global fallback if no theme exists). Pass `target` to resolve the nearest theme scope from a trigger element, or pass `container` to mount into an explicit `HTMLElement`.

### How do I control an open preview programmatically via the handle?

`imagePreview()` returns a handle whose `index`, `scale`, `images`, and `closed` properties are read-only and update synchronously after method calls (`closed` resolves after the exit transition finishes). Call `goTo()` / `next()` / `prev()` before `zoomIn()` because switching images resets zoom to `1x`:

```ts
import { imagePreview } from '@greypan/web-ui'

function openPreview() {
  const preview = imagePreview({
    images: [{ src: '/a.jpg', alt: 'Image A' }, { src: '/b.jpg' }],
    nav: true,
    toolbar: true,
    closable: true,
    indicator: true
  })

  preview.next()
  preview.zoomIn()
}
```

### What keyboard shortcuts and pointer gestures are built in?

Arrow keys switch images regardless of `nav`, `+` / `-` and the mouse wheel zoom (`1x`–`4x`), `0` resets zoom and pan, double-click or single-finger touch double-tap toggles between `1x` and `2x`, and Escape closes. Wheel zoom anchors at the cursor, two-finger pinch (always enabled) anchors at the midpoint between fingers, and toolbar/keyboard/double-click/double-tap zoom anchors at the viewport center. While the preview is open, iOS Safari `gesturestart` / `gesturechange` / `gestureend` events are intercepted locally on the stage so pinching zooms the image instead of the page. Floating controls (counter, close, navigation buttons, and toolbar) automatically respect `--wui-safe-area-*`; override `--wui-safe-area-*: 0px` on an ancestor to opt out. Dragging pans the image (clamped to viewport edges) at any zoom level unless `swipe: true` is switching images at `1x`.

### Why does noScrollLock not let the mouse wheel scroll the page behind the preview?

Because the preview is a full-viewport modal surface that uses wheel and touch gestures for zooming and panning, `noScrollLock` only prevents locking page-level scrolling (such as PageDown, programmatic scrolling, or an outer scroll container) and does not pass wheel events through to the page.
