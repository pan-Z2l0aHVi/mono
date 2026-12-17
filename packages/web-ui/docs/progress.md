# Progress

English | [简体中文](./progress.CN.md)

Linear progress indicator displaying determinate completion along a track, with an optional `sport` loop animation.

## Samples

### Basic

Display determinate progress by setting `value` and an accessible `aria-label`.

```tsx
export default function Demo() {
  return (
    <div className="grid w-full max-w-xl gap-5">
      <web-ui-progress aria-label="Profile completion" value={24}></web-ui-progress>
      <web-ui-progress aria-label="Upload progress" value={62}></web-ui-progress>
      <web-ui-progress aria-label="Sync complete" value={100}></web-ui-progress>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full max-w-xl gap-5">
    <web-ui-progress aria-label="Profile completion" :value="24"></web-ui-progress>
    <web-ui-progress aria-label="Upload progress" :value="62"></web-ui-progress>
    <web-ui-progress aria-label="Sync complete" :value="100"></web-ui-progress>
  </div>
</template>
```

### Custom range

Use a custom `max` for non-100 counts and enable `show-value` to display the rounded percentage beside the track.

```tsx
export default function Demo() {
  return (
    <div className="grid w-full max-w-xl gap-5">
      <web-ui-progress aria-label="Selected items" max={40} value={12} showValue></web-ui-progress>
      <web-ui-progress aria-label="Storage used" max={256} value={192} showValue></web-ui-progress>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full max-w-xl gap-5">
    <web-ui-progress aria-label="Selected items" :max="40" :value="12" show-value></web-ui-progress>
    <web-ui-progress aria-label="Storage used" :max="256" :value="192" show-value></web-ui-progress>
  </div>
</template>
```

### Sport

Enable `sport` to animate the completed indicator as a looping bar across the track while keeping determinate progress semantics.

```tsx
export default function Demo() {
  return (
    <div className="grid w-full max-w-xl gap-5">
      <web-ui-progress aria-label="Verifying files" value={35} sport></web-ui-progress>
      <web-ui-progress aria-label="Building index" max={200} value={130} sport showValue></web-ui-progress>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full max-w-xl gap-5">
    <web-ui-progress aria-label="Verifying files" :value="35" sport></web-ui-progress>
    <web-ui-progress aria-label="Building index" :max="200" :value="130" sport show-value></web-ui-progress>
  </div>
</template>
```

### Styling

Customize track height, border radius, and fill color through CSS custom properties.

```tsx
export default function Demo() {
  return (
    <div className="grid w-full max-w-xl gap-5">
      <web-ui-progress
        aria-label="Success-colored progress"
        className="[--wui-progress-height:12px] [--wui-progress-fill-color:var(--wui-color-success)]"
        value={72}
        showValue
      ></web-ui-progress>
      <web-ui-progress
        aria-label="Thin progress"
        className="[--wui-progress-height:4px] [--wui-progress-radius:2px]"
        value={38}
      ></web-ui-progress>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full max-w-xl gap-5">
    <web-ui-progress
      aria-label="Success-colored progress"
      class="[--wui-progress-height:12px] [--wui-progress-fill-color:var(--wui-color-success)]"
      :value="72"
      show-value
    ></web-ui-progress>
    <web-ui-progress
      aria-label="Thin progress"
      class="[--wui-progress-height:4px] [--wui-progress-radius:2px]"
      :value="38"
    ></web-ui-progress>
  </div>
</template>
```

## API

### Props

| Name         | Description                                                                         | Type      | Default |
| ------------ | ----------------------------------------------------------------------------------- | --------- | ------- |
| `value`      | Current completed amount, clamped to `0..max`; invalid numbers fall back to `0`.    | `number`  | `0`     |
| `max`        | Upper bound; non-finite or non-positive values fall back to `100`.                  | `number`  | `100`   |
| `sport`      | Sport mode: a square-cornered bar sized by progress loops with a non-linear easing. | `boolean` | `false` |
| `show-value` | Shows the rounded percentage beside the track.                                      | `boolean` | `false` |

### CSS Custom Properties

| Name                            | Description                                | Default                                           |
| ------------------------------- | ------------------------------------------ | ------------------------------------------------- |
| `--wui-progress-gap`            | Gap between the track and value label.     | `var(--wui-space-2, 8px)`                         |
| `--wui-progress-height`         | Track height.                              | `8px`                                             |
| `--wui-progress-radius`         | Radius of the track and completed portion. | `var(--wui-radius-control, calc(infinity * 1px))` |
| `--wui-progress-track-color`    | Track background.                          | `var(--wui-color-surface-track, #eeeef3)`         |
| `--wui-progress-fill-color`     | Completed-portion color.                   | `var(--wui-color-accent, #0088fe)`                |
| `--wui-progress-sport-duration` | Loop duration in sport mode.               | `calc(var(--wui-duration-spinner, 800ms) * 1.25)` |
| `--wui-progress-sport-easing`   | Easing curve in sport mode.                | `cubic-bezier(0.65, 0, 0.35, 1)`                  |

## FAQ

### Does progress support an indeterminate state?

No. `web-ui-progress` only expresses determinate progress (`indeterminate` is ignored, and omitting `value` renders `0%`). Use `<web-ui-spinner>` when completion cannot be calculated yet. In `sport` mode, the bar width still reflects `value / max`, `aria-valuenow` stays accurate, and `show-value` continues showing the percentage (under reduced motion, the loop slows from `1s` to `2s` rather than stopping).

### How do I style internal parts beyond CSS custom properties?

The host is `display: block; width: 100%` by default. When you need visual control beyond the documented tokens, target the `base`, `track`, `indicator`, and `value` parts with `::part(...)`. `--wui-progress-percent` and `--wui-progress-sport-shift` are written inline on `indicator` by the component and cannot be overridden externally.

### How does accessibility work for progress and show-value?

The host exposes `role="progressbar"` with `aria-valuemin`, `aria-valuemax`, and `aria-valuenow`, falling back to `Progress` when neither `aria-label` nor `aria-labelledby` is provided. Provide a task-specific label; assistive technologies read the ARIA values and do not repeat the visible `show-value` text.
