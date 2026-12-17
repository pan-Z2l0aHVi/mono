# Avatar

English | [简体中文](./avatar.CN.md)

Displays a user image from `src`, falling back to custom slot content, initials from `name`, or a default person icon.

## Samples

### Image

Display an image with `src`, alternative and accessible text via `alt`, and edge length in pixels via `size`.

```tsx
// The sample image is an inline SVG: the corpus ships no binary assets and does not depend on the network.
const photo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%234f46e5'/%3E%3Ccircle cx='48' cy='56' r='22' fill='%23c7d2fe'/%3E%3Ccircle cx='48' cy='92' r='26' fill='%23a5b4fc'/%3E%3C/svg%3E"

export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar src={photo} alt="Grey" size={40}></web-ui-avatar>
      <web-ui-avatar src={photo} alt="Grey" size={56}></web-ui-avatar>
      <web-ui-avatar src={photo} alt="Grey" size={80}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar :src="photo" alt="Grey" :size="40"></web-ui-avatar>
    <web-ui-avatar :src="photo" alt="Grey" :size="56"></web-ui-avatar>
    <web-ui-avatar :src="photo" alt="Grey" :size="80"></web-ui-avatar>
  </div>
</template>

<script setup lang="ts">
// The sample image is an inline SVG: the corpus ships no binary assets and does not depend on the network.
const photo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%234f46e5'/%3E%3Ccircle cx='48' cy='56' r='22' fill='%23c7d2fe'/%3E%3Ccircle cx='48' cy='92' r='26' fill='%23a5b4fc'/%3E%3C/svg%3E"
</script>
```

### Initials fallback

Without `src`, the avatar renders uppercased initials from up to the first two whitespace-separated words of `name`, paired with a deterministic soft pastel tint.

```tsx
export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar name="Grey Pan" size={56}></web-ui-avatar>
      <web-ui-avatar name="Ada" size={56}></web-ui-avatar>
      <web-ui-avatar name="John Michael Doe" size={56}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar name="Grey Pan" :size="56"></web-ui-avatar>
    <web-ui-avatar name="Ada" :size="56"></web-ui-avatar>
    <web-ui-avatar name="John Michael Doe" :size="56"></web-ui-avatar>
  </div>
</template>
```

### Icon fallback

When `src`, `name`, and the `default` slot are all empty, the built-in person icon is shown.

```tsx
export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar size={40}></web-ui-avatar>
      <web-ui-avatar size={56}></web-ui-avatar>
      <web-ui-avatar size={80}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar :size="40"></web-ui-avatar>
    <web-ui-avatar :size="56"></web-ui-avatar>
    <web-ui-avatar :size="80"></web-ui-avatar>
  </div>
</template>
```

### Sizes

Set `size` in pixels to scale the square container and fallback content; images are center-cropped with `object-fit: cover`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-end gap-4">
      <web-ui-avatar name="S" size={24}></web-ui-avatar>
      <web-ui-avatar name="M" size={32}></web-ui-avatar>
      <web-ui-avatar name="L" size={40}></web-ui-avatar>
      <web-ui-avatar name="XL" size={56}></web-ui-avatar>
      <web-ui-avatar name="XXL" size={80}></web-ui-avatar>
      <web-ui-avatar name="Huge" size={120}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-end gap-4">
    <web-ui-avatar name="S" :size="24"></web-ui-avatar>
    <web-ui-avatar name="M" :size="32"></web-ui-avatar>
    <web-ui-avatar name="L" :size="40"></web-ui-avatar>
    <web-ui-avatar name="XL" :size="56"></web-ui-avatar>
    <web-ui-avatar name="XXL" :size="80"></web-ui-avatar>
    <web-ui-avatar name="Huge" :size="120"></web-ui-avatar>
  </div>
</template>
```

### Square

Set `shape="square"` to render a rounded-square avatar across image, initials, and icon states.

```tsx
// The sample image is an inline SVG: the corpus ships no binary assets and does not depend on the network.
const photo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%234f46e5'/%3E%3Ccircle cx='48' cy='56' r='22' fill='%23c7d2fe'/%3E%3Ccircle cx='48' cy='92' r='26' fill='%23a5b4fc'/%3E%3C/svg%3E"

export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar src={photo} alt="Grey" shape="square" size={56}></web-ui-avatar>
      <web-ui-avatar name="Grey Pan" shape="square" size={56}></web-ui-avatar>
      <web-ui-avatar shape="square" size={56}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar :src="photo" alt="Grey" shape="square" :size="56"></web-ui-avatar>
    <web-ui-avatar name="Grey Pan" shape="square" :size="56"></web-ui-avatar>
    <web-ui-avatar shape="square" :size="56"></web-ui-avatar>
  </div>
</template>

<script setup lang="ts">
// The sample image is an inline SVG: the corpus ships no binary assets and does not depend on the network.
const photo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%234f46e5'/%3E%3Ccircle cx='48' cy='56' r='22' fill='%23c7d2fe'/%3E%3Ccircle cx='48' cy='92' r='26' fill='%23a5b4fc'/%3E%3C/svg%3E"
</script>
```

### Load failure

When the image fails to load, the avatar automatically falls back to `name` initials or the default icon.

```tsx
export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar src="/avatars/missing.png" name="Grey Pan" size={56}></web-ui-avatar>
      <web-ui-avatar src="/avatars/missing.png" size={56}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar src="/avatars/missing.png" name="Grey Pan" :size="56"></web-ui-avatar>
    <web-ui-avatar src="/avatars/missing.png" :size="56"></web-ui-avatar>
  </div>
</template>
```

### Custom fallback content

Provide an element in the `default` slot to override the initials and default icon fallback.

```tsx
export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar size={56}>
        <span className="text-sm font-bold text-(--wui-color-accent)">VIP</span>
      </web-ui-avatar>

      <web-ui-avatar name="Grey Pan" size={56}>
        <span className="text-lg">Guest</span>
      </web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar :size="56">
      <span class="text-sm font-bold text-(--wui-color-accent)">VIP</span>
    </web-ui-avatar>

    <web-ui-avatar name="Grey Pan" :size="56">
      <span class="text-lg">Guest</span>
    </web-ui-avatar>
  </div>
</template>
```

## API

### Props

| Name    | Description                                             | Type                   | Default    |
| ------- | ------------------------------------------------------- | ---------------------- | ---------- |
| `src`   | Image URL; falls back when empty or when loading fails. | `string`               | `''`       |
| `alt`   | Image alternative text.                                 | `string`               | `''`       |
| `name`  | Display name, used for the initials fallback.           | `string`               | `''`       |
| `size`  | avatar edge length (px).                                | `number`               | `40`       |
| `shape` | Shape: `circle` (default) or `square`.                  | `'circle' \| 'square'` | `'circle'` |

### Slots

| Name      | Description                                                                    |
| --------- | ------------------------------------------------------------------------------ |
| `default` | Fallback content when the image fails to load, replacing the default initials. |

## FAQ

### What is the fallback priority and can I pass both src and default slot content?

Content resolves in the order `src` → `default` slot (requires at least one element child) → initials from `name` → built-in person icon. Updating `src` clears any previous load failure so the new URL is tried fresh. Do not provide both `src` and `default` slot content at the same time: when `src` loads successfully, slot content renders layered on top of the image.

### How are initials extracted for names without spaces?

Initials take the uppercased first character of up to the first two whitespace-separated words, so names without spaces (such as `潘某某`) produce only the first character (`潘`). Split the name with a space or use the `default` slot if you need two characters.

### How is the accessible name determined?

The accessible name is taken from `alt`, falling back to `name`, which sets `role="img"` and `aria-label`. When both `alt` and `name` are empty, the avatar is marked decorative (`role="presentation"`, `aria-hidden="true"`) so screen readers skip it.

### How are shape and size values validated?

`shape` accepts only `circle` or `square` (square radius is `min(12px, size × 0.25)`); any other value normalizes back to `circle`. `size` is used directly as a numeric pixel value without clamping or fallback, so ensure the caller passes a valid positive number.
