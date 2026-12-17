# ProgressCircle

English | [简体中文](./progress-circle.CN.md)

SVG circular progress indicator for determinate completion, supporting `ring` and `pie` variants.

## Samples

### Variants and basic usage

Switch between the default `ring` track and the filled `pie` sector using `variant`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle aria-label="Ring progress 25%" value={25} showValue></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="Ring progress 72%" value={72} showValue></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="Pie progress 40%" variant="pie" value={40}></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="Pie progress 85%" variant="pie" value={85}></web-ui-progress-circle>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-progress-circle aria-label="Ring progress 25%" :value="25" show-value></web-ui-progress-circle>
    <web-ui-progress-circle aria-label="Ring progress 72%" :value="72" show-value></web-ui-progress-circle>
    <web-ui-progress-circle aria-label="Pie progress 40%" variant="pie" :value="40"></web-ui-progress-circle>
    <web-ui-progress-circle aria-label="Pie progress 85%" variant="pie" :value="85"></web-ui-progress-circle>
  </div>
</template>
```

### Value display and placement

Combine `show-value` with `value-placement` (`center`, `left`, `right`, `top`, `bottom`) independently of `variant`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle
        aria-label="Centered value"
        value={68}
        showValue
        valuePlacement="center"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Left value"
        value={68}
        showValue
        valuePlacement="left"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Right value"
        value={68}
        showValue
        valuePlacement="right"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Top value"
        variant="pie"
        value={68}
        showValue
        valuePlacement="top"
        className="pb-5"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Bottom value"
        variant="pie"
        value={68}
        showValue
        valuePlacement="bottom"
        className="pt-5"
      ></web-ui-progress-circle>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-progress-circle
      aria-label="Centered value"
      :value="68"
      show-value
      value-placement="center"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Left value"
      :value="68"
      show-value
      value-placement="left"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Right value"
      :value="68"
      show-value
      value-placement="right"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Top value"
      variant="pie"
      :value="68"
      show-value
      value-placement="top"
      class="pb-5"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Bottom value"
      variant="pie"
      :value="68"
      show-value
      value-placement="bottom"
      class="pt-5"
    ></web-ui-progress-circle>
  </div>
</template>
```

### Custom slot

Provide default slot content to replace the built-in percentage, paired with `aria-valuetext` for assistive technologies.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle aria-label="Step progress" aria-valuetext="3 of 5 steps completed" max={5} value={3}>
        3/5
      </web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Storage quota"
        aria-valuetext="192 GB of 256 GB used"
        variant="pie"
        max={256}
        value={192}
        valuePlacement="right"
      >
        192 / 256 GB
      </web-ui-progress-circle>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-progress-circle aria-label="Step progress" aria-valuetext="3 of 5 steps completed" :max="5" :value="3">
      3/5
    </web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Storage quota"
      aria-valuetext="192 GB of 256 GB used"
      variant="pie"
      :max="256"
      :value="192"
      value-placement="right"
    >
      192 / 256 GB
    </web-ui-progress-circle>
  </div>
</template>
```

### Styling

Customize diameter, font size, stroke width, linecap, and colors with CSS custom properties.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle
        aria-label="Large success ring"
        className="[--wui-progress-circle-size:72px] [--wui-progress-circle-font-size:16px] [--wui-progress-circle-stroke-width:14] [--wui-progress-circle-fill-color:var(--wui-color-success)]"
        value={84}
        showValue
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Thin butt-cap ring"
        className="[--wui-progress-circle-size:64px] [--wui-progress-circle-stroke-width:4] [--wui-progress-circle-linecap:butt]"
        value={56}
        showValue
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Large warning pie"
        variant="pie"
        className="[--wui-progress-circle-size:64px] [--wui-progress-circle-fill-color:var(--wui-color-warning)]"
        value={60}
      ></web-ui-progress-circle>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-progress-circle
      aria-label="Large success ring"
      class="[--wui-progress-circle-size:72px] [--wui-progress-circle-font-size:16px] [--wui-progress-circle-stroke-width:14] [--wui-progress-circle-fill-color:var(--wui-color-success)]"
      :value="84"
      show-value
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Thin butt-cap ring"
      class="[--wui-progress-circle-size:64px] [--wui-progress-circle-stroke-width:4] [--wui-progress-circle-linecap:butt]"
      :value="56"
      show-value
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Large warning pie"
      variant="pie"
      class="[--wui-progress-circle-size:64px] [--wui-progress-circle-fill-color:var(--wui-color-warning)]"
      :value="60"
    ></web-ui-progress-circle>
  </div>
</template>
```

## API

### Props

| Name              | Description                                                                      | Type                                                 | Default    |
| ----------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------- | ---------- |
| `value`           | Current completed amount, clamped to `0..max`; invalid numbers fall back to `0`. | `number`                                             | `0`        |
| `max`             | Upper bound; non-finite or non-positive values fall back to `100`.               | `number`                                             | `100`      |
| `variant`         | Visual style: `ring` for a circular track, `pie` for a filled sector.            | `'ring' \| 'pie'`                                    | `'ring'`   |
| `show-value`      | Displays the rounded percentage when no custom default slot content is provided. | `boolean`                                            | `false`    |
| `value-placement` | Position of the value or slot relative to the graphic, orthogonal to `variant`.  | `'center' \| 'left' \| 'right' \| 'top' \| 'bottom'` | `'center'` |

### Slots

| Name    | Description                                                                                |
| ------- | ------------------------------------------------------------------------------------------ |
| default | Custom value or status content; automatically shown and overrides the built-in percentage. |

### CSS Custom Properties

| Name                                 | Description                                                                                   | Default                                   |
| ------------------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `--wui-progress-circle-size`         | Graphic diameter (width and height).                                                          | `48px`                                    |
| `--wui-progress-circle-stroke-width` | Relative stroke width in `ring` mode (unitless in the `100×100` viewBox, clamped to `0..50`). | `12`                                      |
| `--wui-progress-circle-linecap`      | Linecap in `ring` mode (`round`, `butt`, or `square`).                                        | `round`                                   |
| `--wui-progress-circle-track-color`  | `track` color.                                                                                | `var(--wui-color-surface-track, #eeeef3)` |
| `--wui-progress-circle-fill-color`   | `indicator` fill color.                                                                       | `var(--wui-color-accent, #0088fe)`        |
| `--wui-progress-circle-gap`          | Gap between `svg` and `value` for non-`center` placements.                                    | `var(--wui-space-2, 8px)`                 |
| `--wui-progress-circle-font-size`    | Font size of the built-in percentage or default slot content.                                 | `var(--wui-font-size-caption, 12px)`      |

## FAQ

### How do custom slot content and accessibility work together?

Passing non-empty default slot content displays it automatically and overrides the built-in percentage without requiring `show-value`. Because `role="progressbar"` has presentational children (`childrenPresentational: true`), pair custom non-percentage copy with `aria-valuetext` and avoid placing interactive controls (such as buttons or links) inside the slot. When neither `aria-label` nor `aria-labelledby` is provided, the accessible name falls back to `Progress`.

### Does progress-circle support indeterminate loading?

No. `web-ui-progress-circle` is strictly for determinate progress; use `<web-ui-spinner>` for indeterminate loading states.

### What shadow parts and stroke units are used for styling?

Public style parts are `base`, `svg`, `track`, `indicator`, and `value`. `--wui-progress-circle-stroke-width` is a unitless number in the `100×100` viewBox coordinate space (clamped to `0..50`). `--wui-progress-dashoffset` is written inline on `indicator` by the component and cannot be overridden externally.
