# Spinner

English | [简体中文](./spinner.CN.md)

A loading spinner that can be rendered declaratively in-page or mounted as a full-screen overlay via `WebUiSpinner.show()` / `hide()`.

## Samples

### Basic

Renders inline spinners with custom pixel dimensions via `size` and custom colors via `color`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-end gap-6">
      <span class="flex flex-col items-center gap-2">
        <web-ui-spinner size={16}></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">16</span>
      </span>
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">24 (default)</span>
      </span>
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner size={48} aria-label="Submitting"></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">48, with a custom accessible name</span>
      </span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-end gap-6">
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner :size="16"></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">16</span>
    </span>
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">24 (default)</span>
    </span>
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner :size="48" aria-label="Submitting"></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">48, with a custom accessible name</span>
    </span>
  </div>
</template>
```

### Variants

By default, `variant="icon"` renders only the indicator. `variant="box"` adds an iOS HUD-style translucent dark rounded rectangle with light foreground so the spinner stays legible over images and busy surfaces.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200">
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
          <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
          <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
          <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
        </svg>
        <web-ui-spinner size={28} variant="icon"></web-ui-spinner>
      </div>
      <div className="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200">
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
          <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
          <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
          <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
        </svg>
        <web-ui-spinner size={28} variant="box"></web-ui-spinner>
      </div>
      <div className="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200">
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
          <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
          <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
          <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
        </svg>
        <web-ui-spinner size={28} variant="box" description="Loading image"></web-ui-spinner>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <div
      class="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200"
    >
      <svg class="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
        <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
        <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
        <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
      </svg>
      <web-ui-spinner :size="28" variant="icon"></web-ui-spinner>
    </div>
    <div
      class="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200"
    >
      <svg class="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
        <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
        <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
        <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
      </svg>
      <web-ui-spinner :size="28" variant="box"></web-ui-spinner>
    </div>
    <div
      class="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200"
    >
      <svg class="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
        <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
        <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
        <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
      </svg>
      <web-ui-spinner :size="28" variant="box" description="Loading image"></web-ui-spinner>
    </div>
  </div>
</template>
```

### Description text

Adds loading text through either the `description` attribute or the `description` slot.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-6">
      <web-ui-spinner size={32} description="Loading data"></web-ui-spinner>
      <web-ui-spinner size={32}>
        <span slot="description" className="text-sm text-(--wui-color-text-secondary)">
          Loading data · step 2 of 5
        </span>
      </web-ui-spinner>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-6">
    <web-ui-spinner :size="32" description="Loading data"></web-ui-spinner>
    <web-ui-spinner :size="32">
      <span slot="description" class="text-sm text-(--wui-color-text-secondary)"> Loading data · step 2 of 5 </span>
    </web-ui-spinner>
  </div>
</template>
```

### Full-screen instance

Mounts a non-blocking full-screen spinner with `WebUiSpinner.show()` and closes it via `duration` or `WebUiSpinner.hide()`. Pass `variant: 'box'` to show a centered translucent dark HUD box.

```tsx
import { WebUiSpinner } from '@greypan/web-ui'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button onClick={() => WebUiSpinner.show()}>show()</web-ui-button>
      <web-ui-button onClick={() => WebUiSpinner.hide()}>hide()</web-ui-button>
      <web-ui-button onClick={() => WebUiSpinner.show({ size: 16 })}>Small (16px)</web-ui-button>
      <web-ui-button onClick={() => WebUiSpinner.show({ size: 64, duration: 2000 })}>Large (64px)</web-ui-button>
      <web-ui-button
        onClick={() => WebUiSpinner.show({ description: 'Syncing cloud files, about 10 seconds', duration: 10000 })}
      >
        With description, 10 seconds
      </web-ui-button>
      <web-ui-button
        onClick={() => WebUiSpinner.show({ variant: 'box', size: 32, description: 'Processing', duration: 2000 })}
      >
        Box variant (2s)
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button @click="show">show()</web-ui-button>
    <web-ui-button @click="hide">hide()</web-ui-button>
    <web-ui-button @click="showSmall">Small (16px)</web-ui-button>
    <web-ui-button @click="showLarge">Large (64px)</web-ui-button>
    <web-ui-button @click="showWithDescription">With description, 10 seconds</web-ui-button>
    <web-ui-button @click="showBox">Box variant (2s)</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { WebUiSpinner } from '@greypan/web-ui'

function show() {
  WebUiSpinner.show()
}

function hide() {
  WebUiSpinner.hide()
}

function showSmall() {
  WebUiSpinner.show({ size: 16 })
}

function showLarge() {
  WebUiSpinner.show({ size: 64, duration: 2000 })
}

function showWithDescription() {
  WebUiSpinner.show({ description: 'Syncing cloud files, about 10 seconds', duration: 10000 })
}

function showBox() {
  WebUiSpinner.show({ variant: 'box', size: 32, description: 'Processing', duration: 2000 })
}
</script>
```

### Speed

Adjusts rotation speed by overriding `--wui-duration-spinner` on the host.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner size={32}></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">800ms (default)</span>
      </span>
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner size={32} className="[--wui-duration-spinner:400ms]"></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">400ms</span>
      </span>
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner size={32} className="[--wui-duration-spinner:1600ms]"></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">1600ms</span>
      </span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner :size="32"></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">800ms (default)</span>
    </span>
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner :size="32" class="[--wui-duration-spinner:400ms]"></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">400ms</span>
    </span>
    <span className="flex flex-col items-center gap-2">
      <web-ui-spinner :size="32" class="[--wui-duration-spinner:1600ms]"></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">1600ms</span>
    </span>
  </div>
</template>
```

## API

### Props

| Name          | Description                                                                                                                                                   | Type              | Default  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | -------- |
| `size`        | Spinner size in pixels.                                                                                                                                       | `number`          | `24`     |
| `variant`     | Visual variant: `icon` renders the indicator only, `box` adds a translucent dark rounded backdrop with vertical layout; invalid values fall back to `'icon'`. | `'icon' \| 'box'` | `'icon'` |
| `description` | Description text, laid out by the component (centered, at most 240px; secondary text color in `icon`, `--wui-spinner-box-color` in `box`).                    | `string`          | `''`     |
| `color`       | Indicator color, a CSS color value; when empty it follows the active `variant`'s default foreground color.                                                    | `string`          | `''`     |

### Slots

| Name          | Description                                                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `description` | The second description channel: the content is laid out entirely by you, and supplying it together with the attribute renders two lines. Inherits light centered text in `variant="box"`. |

### Options

| Name          | Description                                                                                                       | Type              | Default  |
| ------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------- | -------- |
| `size`        | Instance size; written to the instance's `size` only when truthy, so `0` is ignored and the default `24` remains. | `number`          | `24`     |
| `variant`     | Instance visual variant (`'icon'` or `'box'`); invalid values fall back to `'icon'`.                              | `'icon' \| 'box'` | `'icon'` |
| `description` | Instance description text, using the attribute channel; an empty string means unset.                              | `string`          | `''`     |
| `color`       | Instance indicator color, a CSS color value; an empty string means unset.                                         | `string`          | `''`     |
| `duration`    | When greater than `0`, calls `hide()` automatically on expiry; when omitted or `0` the instance stays up.         | `number`          | -        |

### Methods

| Name                          | Description                                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WebUiSpinner.show(options?)` | Mounts a full-screen instance in the theme overlay container (the body's default overlay container when there is no theme) and returns it; the instance is non-modal and does not block page interaction or scrolling. A new instance removes the previous imperative instance on mount, and on `duration` expiry `hide()` is called. |
| `WebUiSpinner.hide()`         | Closes the instance's dialog, clears the `duration` timer, and removes the instance mounted by `show()` from the overlay container; does nothing when there is none.                                                                                                                                                                  |

### Behavior

The accessible name is added by the component: a missing `role` becomes `status` and a missing `aria-label` becomes `Loading`; when both already exist they are not overwritten.

The dimension has a single entry point, `size`; overriding `--wui-spinner-size` on the host has no effect.

An imperative instance is mounted in the theme's overlay container (the body's default overlay container when there is no theme scope), so the description, the speed (`--wui-duration-spinner`), and the layer (`--wui-layer-loading`) all follow the theme.

The component does not clean up for you. When `duration` is omitted or `0` the instance stays up, and only `hide()` or replacement by a new instance takes it down. The imperative instance does not lock page scrolling.

### Color

Under `variant="icon"`, the indicator and description text default to the host's `--wui-color-text-secondary`. Under `variant="box"`, the component uses a fixed translucent dark backdrop (`--wui-spinner-box-bg`) with a white foreground (`--wui-spinner-box-color`) in both light and dark themes so it stays legible over light or dark media.

The `color` attribute overrides only the indicator color with any CSS color value (both the declarative attribute and the `color` option of `show()` use it) without affecting `description` text. When styling custom elements inside the `description` slot with `variant="box"`, ensure sufficient contrast against the dark backdrop.

### CSS Custom Properties

| Name                      | Description                                                             | Default                |
| ------------------------- | ----------------------------------------------------------------------- | ---------------------- |
| `--wui-spinner-size`      | Spinner width and height; overriding it has no effect, use `size`.      | `24px`                 |
| `--wui-spinner-box-bg`    | Translucent backdrop color for `variant="box"`.                         | `rgb(28 28 30 / 0.78)` |
| `--wui-spinner-box-color` | Default indicator and description color for `variant="box"`.            | `#fff`                 |
| `--wui-duration-spinner`  | Rotation cycle; slowed to `1600ms` under reduced motion, never stopped. | `800ms`                |
| `--wui-layer-loading`     | `z-index` of the imperative overlay, a layer token of the theme.        | `3000`                 |

## FAQ

### What is the difference between the description attribute and the description slot?

The `description` attribute renders a component-styled text line, while the `description` slot lets you control the layout yourself. They are not mutually exclusive—providing both renders two lines. Under `variant="icon"`, declarative spinners place the description to the right of the spinner whereas full-screen instances place it below; under `variant="box"`, both declarative and full-screen instances center the description below the spinner inside the box.

### Does WebUiSpinner.show() block clicks or stack multiple overlays?

No. The full-screen overlay is pointer-transparent and does not block clicks, focus, or scrolling. Calling `show()` again replaces the previous imperative instance instead of stacking, and `hide()` closes it while clearing any pending `duration` timer.

### Why does overriding --wui-spinner-size not resize the spinner?

Use the `size` attribute/option (in pixels) to resize the spinner; overriding `--wui-spinner-size` on the host has no effect. Note that in `show()`, `size: 0` is ignored and keeps the default `24`.
