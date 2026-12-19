# Option

English | [简体中文](./option.CN.md)

An option item used inside `<web-ui-select>`, `<web-ui-multi-select>`, `<web-ui-autocomplete>`, and `<web-ui-combobox>`, with optional `prefix` and `suffix` slots.

## Samples

### Basic option

Define options with `value` for the submitted value and `label` for the displayed text.

```tsx
export default function Demo() {
  return (
    <web-ui-select placeholder="Select an option">
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="svelte" label="Svelte"></web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select placeholder="Select an option">
    <web-ui-option value="vue" label="Vue"></web-ui-option>
    <web-ui-option value="react" label="React"></web-ui-option>
    <web-ui-option value="svelte" label="Svelte"></web-ui-option>
  </web-ui-select>
</template>
```

### Prefix and suffix icons

Use the default slot for text when `label` is omitted, and place icons in `prefix` or `suffix`.

```tsx
import { lucideImage, lucideStar } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-select placeholder="Select an option">
      <web-ui-option value="photo">
        <web-ui-icon slot="prefix" size={14} icon={lucideImage}></web-ui-icon>
        Photos
      </web-ui-option>
      <web-ui-option value="starred">
        <web-ui-icon slot="prefix" size={14} icon={lucideStar}></web-ui-icon>
        Starred
      </web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select placeholder="Select an option">
    <web-ui-option value="photo">
      <web-ui-icon slot="prefix" :size="14" :icon="lucideImage"></web-ui-icon>
      Photos
    </web-ui-option>
    <web-ui-option value="starred">
      <web-ui-icon slot="prefix" :size="14" :icon="lucideStar"></web-ui-icon>
      Starred
    </web-ui-option>
  </web-ui-select>
</template>

<script setup lang="ts">
import { lucideImage, lucideStar } from '@greypan/web-ui/icons'
</script>
```

### Disabled items

Mark unavailable items with `disabled` so they cannot be selected and are skipped by keyboard navigation.

```tsx
export default function Demo() {
  return (
    <web-ui-select placeholder="Select an option">
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="svelte" label="Svelte (unavailable)" disabled></web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select placeholder="Select an option">
    <web-ui-option value="vue" label="Vue"></web-ui-option>
    <web-ui-option value="svelte" label="Svelte (unavailable)" disabled></web-ui-option>
  </web-ui-select>
</template>
```

### Custom size

Override option height using `--wui-option-height`.

```tsx
export default function Demo() {
  return (
    <web-ui-select placeholder="Choose" style={{ '--wui-option-height': '44px' }}>
      <web-ui-option value="one">One</web-ui-option>
      <web-ui-option value="two">Two</web-ui-option>
    </web-ui-select>
  )
}
```

```vue
<template>
  <web-ui-select placeholder="Choose" style="--wui-option-height: 44px"
    ><web-ui-option value="one">One</web-ui-option><web-ui-option value="two">Two</web-ui-option></web-ui-select
  >
</template>
```

## API

### Props

| Name       | Description                                                                                                    | Type      | Default |
| ---------- | -------------------------------------------------------------------------------------------------------------- | --------- | ------- |
| `value`    | Value submitted to the container when selected.                                                                | `string`  | `''`    |
| `label`    | Displayed text; defaults to the default slot's text content.                                                   | `string`  | `''`    |
| `disabled` | Disabled item: stays in the list but cannot be selected; keyboard navigation skips it.                         | `boolean` | `false` |
| `selected` | Selected state, written back by the container; setting the `selected` attribute does not notify the container. | `boolean` | `false` |

### Slots

| Name      | Description                                                |
| --------- | ---------------------------------------------------------- |
| `prefix`  | Icon or marker to the left of the text.                    |
| `default` | Option text; when `label` is empty this text is the label. |
| `suffix`  | Icon or marker to the right of the text.                   |

### CSS Custom Properties

| Name                         | Description                              | Default |
| ---------------------------- | ---------------------------------------- | ------- |
| `--wui-option-check-display` | Display value of the selected check icon | `block` |

## FAQ

### Does web-ui-option emit events or submit form values directly?

No. Selection events and form submission are handled by the parent `<web-ui-select>`, `<web-ui-multi-select>`, `<web-ui-autocomplete>`, or `<web-ui-combobox>`, which writes `selected` back to each option; setting `selected` directly on an option does not notify the parent.

### How does option height customization fall back?

`--wui-option-height` falls back to `--wui-menu-item-height`, then `--wui-control-size` (default `36px`). You can set any of these tokens on the parent container or an individual option.
