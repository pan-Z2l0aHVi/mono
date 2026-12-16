# ProgressCircle

English | [简体中文](./progress-circle.CN.md)

progress-circle / circular progress indicator: an SVG-based progress indicator supporting `ring` and `pie` variants for determinate progress.

## Samples

### Variants and basic usage

`variant` defaults to `ring` and switches to a filled sector chart when set to `pie`. `value` is clamped to `0..max`, and the host always exposes `role="progressbar"`; provide an accessible name via `aria-label`.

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

`show-value` renders the rounded percentage, and `value-placement` (`center`, `left`, `right`, `top`, `bottom`; default `center`) positions the value relative to the graphic independently of `variant`.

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
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Bottom value"
        variant="pie"
        value={68}
        showValue
        valuePlacement="bottom"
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
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Bottom value"
      variant="pie"
      :value="68"
      show-value
      value-placement="bottom"
    ></web-ui-progress-circle>
  </div>
</template>
```

### Custom slot

Passing non-empty default slot content automatically shows it and replaces the built-in percentage text without requiring `show-value`. Pair custom non-percentage copy with `aria-valuetext` so assistive technologies announce the full status.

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

Diameter, value font size, relative stroke width, linecap, colors, and gap are all controlled through CSS Custom Properties. `--wui-progress-circle-stroke-width` is a unitless number in the `100×100` viewBox coordinate space (clamped to `0..50`).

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

### Parts

The public style parts are `base`, `svg`, `track`, `indicator`, and `value`. `--wui-progress-dashoffset` is written by the component into the `indicator`'s inline style and cannot be overridden externally.

### Accessibility

The host carries `role="progressbar"` and always maintains `aria-valuemin`, `aria-valuemax`, and `aria-valuenow`. When neither `aria-label` nor `aria-labelledby` is provided, the accessible name falls back to the built-in English `Progress`. `web-ui-progress-circle` is strictly for determinate progress; use `web-ui-spinner` for indeterminate loading states.

Per the ARIA specification, `role="progressbar"` has `childrenPresentational: true`. The built-in percentage text is visual-only; when placing custom non-percentage status inside the default slot, pair it with `aria-valuetext` and avoid placing interactive controls such as buttons or links inside the slot.
