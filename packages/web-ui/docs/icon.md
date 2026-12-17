# Icon

English | [简体中文](./icon.CN.md)

Renders an Iconify data object as an `aria-hidden="true"` `<svg>` with configurable size, color, and spin animation.

## Samples

### Basic

Import icon objects from `@greypan/web-ui/icons` and pass them to the `icon` property.

```tsx
import { lucideFolderOpen, lucideSearch, lucideSettings } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <span className="flex items-center gap-2">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
        Search
      </span>
      <span className="flex items-center gap-2">
        <web-ui-icon icon={lucideFolderOpen}></web-ui-icon>
        Open project
      </span>
      <span className="flex items-center gap-2">
        <web-ui-icon icon={lucideSettings}></web-ui-icon>
        Settings
      </span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <span class="flex items-center gap-2">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
      Search
    </span>
    <span class="flex items-center gap-2">
      <web-ui-icon :icon="lucideFolderOpen"></web-ui-icon>
      Open project
    </span>
    <span class="flex items-center gap-2">
      <web-ui-icon :icon="lucideSettings"></web-ui-icon>
      Settings
    </span>
  </div>
</template>

<script setup lang="ts">
import { lucideFolderOpen, lucideSearch, lucideSettings } from '@greypan/web-ui/icons'
</script>
```

### Bring your own icon data

Pass any valid `IconifyIcon` object (hand-written or from an `@iconify-json/*` package) directly to `icon`.

```tsx
const clock = {
  width: 24,
  height: 24,
  body: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2" d="M12 7v5l3 3"/>'
}

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <span className="flex items-center gap-2">
        <web-ui-icon icon={clock}></web-ui-icon>
        Default 16px
      </span>
      <span className="flex items-center gap-2">
        <web-ui-icon icon={clock} size={32} color="#007aff"></web-ui-icon>
        32px
      </span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <span class="flex items-center gap-2">
      <web-ui-icon :icon="clock"></web-ui-icon>
      Default 16px
    </span>
    <span class="flex items-center gap-2">
      <web-ui-icon :icon="clock" :size="32" color="#007aff"></web-ui-icon>
      32px
    </span>
  </div>
</template>

<script setup lang="ts">
const clock = {
  width: 24,
  height: 24,
  body: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2" d="M12 7v5l3 3"/>'
}
</script>
```

### Size

Set `size` (in pixels, default `16`) to scale the icon proportionally using its viewBox.

```tsx
import { lucideStar } from '@greypan/web-ui/icons'

const sizes = [14, 18, 24, 32]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-end gap-6">
      {sizes.map(size => (
        <span key={size} className="flex flex-col items-center gap-2">
          <web-ui-icon icon={lucideStar} size={size}></web-ui-icon>
          <span className="text-xs text-(--wui-color-text-secondary)">{size}</span>
        </span>
      ))}
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-end gap-6">
    <span v-for="size in sizes" :key="size" class="flex flex-col items-center gap-2">
      <web-ui-icon :icon="lucideStar" :size="size"></web-ui-icon>
      <span class="text-xs text-(--wui-color-text-secondary)">{{ size }}</span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { lucideStar } from '@greypan/web-ui/icons'

const sizes = [14, 18, 24, 32]
</script>
```

### Color

Customize icon color via the `color` prop, `--wui-icon-color`, or inherited text color.

```tsx
import { lucideHeart } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <span className="flex items-center gap-2 text-(--wui-color-danger)">
        <web-ui-icon icon={lucideHeart}></web-ui-icon>
        Follows the text color
      </span>
      <web-ui-icon icon={lucideHeart} color="#007aff"></web-ui-icon>
      <web-ui-icon icon={lucideHeart} className="[--wui-icon-color:#34c759]"></web-ui-icon>
      <web-ui-icon icon={lucideHeart} color="#007aff" className="[--wui-icon-color:#34c759]"></web-ui-icon>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <span class="flex items-center gap-2 text-(--wui-color-danger)">
      <web-ui-icon :icon="lucideHeart"></web-ui-icon>
      Follows the text color
    </span>
    <web-ui-icon :icon="lucideHeart" color="#007aff"></web-ui-icon>
    <web-ui-icon :icon="lucideHeart" class="[--wui-icon-color:#34c759]"></web-ui-icon>
    <web-ui-icon :icon="lucideHeart" color="#007aff" class="[--wui-icon-color:#34c759]"></web-ui-icon>
  </div>
</template>

<script setup lang="ts">
import { lucideHeart } from '@greypan/web-ui/icons'
</script>
```

### Spin

Enable `spin` to rotate the icon continuously, useful for loading indicators.

```tsx
import { lucideLoaderCircle } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [spinning, setSpinning] = useState(true)

  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-icon icon={lucideLoaderCircle} size={24} spin={spinning}></web-ui-icon>
      <web-ui-checkbox checked={spinning} onChange={event => setSpinning(event.currentTarget.checked)}>
        Spin
      </web-ui-checkbox>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-icon :icon="lucideLoaderCircle" :size="24" :spin="spinning"></web-ui-icon>
    <web-ui-checkbox :checked="spinning" @change="spinning = $event.target.checked">Spin</web-ui-checkbox>
  </div>
</template>

<script setup lang="ts">
import { lucideLoaderCircle } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const spinning = ref(true)
</script>
```

### Combined with button

Place icons in `<web-ui-button>` `prefix`/`suffix` slots or inside an icon-only button with an `aria-label`.

```tsx
import { lucideChevronLeft, lucideDownload, lucideUpload } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button>
        <web-ui-icon slot="prefix" icon={lucideUpload}></web-ui-icon>
        Upload
      </web-ui-button>
      <web-ui-button variant="secondary">
        <web-ui-icon slot="suffix" icon={lucideDownload}></web-ui-icon>
        Download
      </web-ui-button>
      <web-ui-button icon aria-label="Previous page">
        <web-ui-icon icon={lucideChevronLeft}></web-ui-icon>
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button>
      <web-ui-icon slot="prefix" :icon="lucideUpload"></web-ui-icon>
      Upload
    </web-ui-button>
    <web-ui-button variant="secondary">
      <web-ui-icon slot="suffix" :icon="lucideDownload"></web-ui-icon>
      Download
    </web-ui-button>
    <web-ui-button icon aria-label="Previous page">
      <web-ui-icon :icon="lucideChevronLeft"></web-ui-icon>
    </web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronLeft, lucideDownload, lucideUpload } from '@greypan/web-ui/icons'
</script>
```

### Icon gallery

Iterate `iconGallery` from `@greypan/web-ui/icons` to browse all bundled icons and their camelCase export names.

```tsx
import { iconGallery } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-4">
      {Object.entries(iconGallery).map(([name, icon]) => (
        <span key={name} className="flex min-w-0 w-full flex-col items-center gap-2">
          <web-ui-icon icon={icon}></web-ui-icon>
          <span className="w-full break-words text-center text-xs leading-tight text-(--wui-color-text-secondary)">
            {name}
          </span>
        </span>
      ))}
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-4">
    <span v-for="(icon, name) in iconGallery" :key="name" class="flex min-w-0 w-full flex-col items-center gap-2">
      <web-ui-icon :icon="icon"></web-ui-icon>
      <span class="w-full break-words text-center text-xs leading-tight text-(--wui-color-text-secondary)">
        {{ name }}
      </span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { iconGallery } from '@greypan/web-ui/icons'
</script>
```

## API

### Props

| Name    | Description                                                                       | Type          | Default |
| ------- | --------------------------------------------------------------------------------- | ------------- | ------- |
| `icon`  | Iconify data object; passed only as a property, and an icon name is not accepted. | `IconifyIcon` | -       |
| `spin`  | Rotation animation.                                                               | `boolean`     | `false` |
| `size`  | Pixel size, written into both the `<svg>`'s `width` and `height`.                 | `number`      | `16`    |
| `color` | Icon color; when empty, `--wui-icon-color` is read first, then the text color.    | `string`      | -       |

### CSS Custom Properties

| Name                  | Description                                                                 | Default   |
| --------------------- | --------------------------------------------------------------------------- | --------- |
| `--wui-icon-color`    | Icon color; the `color` property overrides it                               | `inherit` |
| `--wui-duration-spin` | Rotation period of `spin`; slows to `1600ms` under reduce, without stopping | `600ms`   |

## FAQ

### Why does icon require a property binding instead of a string name?

`icon` accepts an `IconifyIcon` data object (`{ body, width?, height?, left?, top? }`) via property binding so icons can be tree-shaken and custom SVGs work without a global registry. Passing nothing renders no `<svg>` at all. Unlike `spin`, `size`, and `color`, `icon` does not reflect to an HTML attribute.

### How is icon color resolved?

Color resolves in order: the `color` property takes highest priority, followed by `--wui-icon-color`, and finally the inherited text color (`currentColor`).

### How do I make an icon accessible?

`<web-ui-icon>` renders with `aria-hidden="true"` and `user-select: none`, so it carries no accessible name of its own. Always rely on adjacent visible text or set `aria-label` on the enclosing interactive control (such as an icon-only button).

### What happens to spin under reduced motion?

Under `prefers-reduced-motion` or `motion="reduced"` on `<web-ui-theme>`, `--wui-duration-spin` slows from `600ms` to `1600ms` instead of stopping completely so loading indicators do not appear frozen.

### Why is my custom icon clipped or misaligned?

The SVG `viewBox` comes from `left`, `top`, `width`, and `height` on the `IconifyIcon` object, defaulting to `0 0 16 16`. When hand-building an icon object, make sure `width` and `height` match your SVG path's actual coordinate system.
