# Checkbox Group

English | [简体中文](./checkbox-group.CN.md)

Manages a group of `<web-ui-checkbox>` elements as a single `string[]` value with unified events, layout direction, and group-level form controls.

## Samples

### Checkbox group

Bind `value` as a `string[]` and listen to `input` (or `change`) to keep child `<web-ui-checkbox>` selections in sync.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [picked, setPicked] = useState(['banana'])

  return (
    <web-ui-checkbox-group name="fruit" value={picked} onInput={event => setPicked(event.currentTarget.value)}>
      <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
      <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
    </web-ui-checkbox-group>
  )
}
```

```vue
<template>
  <web-ui-checkbox-group name="fruit" :value="picked" @input="onInput">
    <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
    <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
    <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
  </web-ui-checkbox-group>
</template>

<script setup lang="ts">
import type { WebUiCheckboxGroup, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const picked = ref(['banana'])

function onInput(event: WebUiEvent<WebUiCheckboxGroup, 'input'>) {
  picked.value = event.currentTarget.value
}
</script>
```

### Direction

Use `direction` to arrange checkboxes vertically (default) or horizontally.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap gap-8">
      <div className="flex flex-col gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">direction: vertical (default)</span>
        <web-ui-checkbox-group value={['apple']}>
          <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
          <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
        </web-ui-checkbox-group>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">direction: horizontal</span>
        <web-ui-checkbox-group direction="horizontal" value={['apple']}>
          <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
          <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
        </web-ui-checkbox-group>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-8">
    <div class="flex flex-col gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">direction: vertical (default)</span>
      <web-ui-checkbox-group :value="['apple']">
        <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
        <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      </web-ui-checkbox-group>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">direction: horizontal</span>
      <web-ui-checkbox-group direction="horizontal" :value="['apple']">
        <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
        <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      </web-ui-checkbox-group>
    </div>
  </div>
</template>
```

### Member gap

Vertical spacing is controlled by `--wui-checkbox-group-vertical-gap` (default `var(--wui-space-2)`, `8px`). Horizontal spacing is controlled by `--wui-checkbox-group-horizontal-gap` (default `var(--wui-space-4)`, `16px`, wider than the `8px` internal gap between box and label so adjacent boxes stay visually paired with their own labels). Override either token to tune that direction.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-6">
      <web-ui-checkbox-group direction="horizontal" value={['apple']}>
        <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
        <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
        <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
      </web-ui-checkbox-group>

      <web-ui-checkbox-group
        direction="horizontal"
        className="[--wui-checkbox-group-horizontal-gap:24px]"
        value={['apple']}
      >
        <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
        <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
        <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
      </web-ui-checkbox-group>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-6">
    <web-ui-checkbox-group direction="horizontal" :value="['apple']">
      <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
      <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
    </web-ui-checkbox-group>

    <web-ui-checkbox-group direction="horizontal" class="[--wui-checkbox-group-horizontal-gap:24px]" :value="['apple']">
      <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
      <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      <web-ui-checkbox value="cherry">Cherry</web-ui-checkbox>
    </web-ui-checkbox-group>
  </div>
</template>
```

### Group-level disabled and required

Set `disabled` to disable all members together and `required` to block native form submission when no items are selected.

```tsx
export default function Demo() {
  return (
    <web-ui-checkbox-group name="toppings" value={['cheese']} required disabled>
      <web-ui-checkbox value="cheese">Cheese</web-ui-checkbox>
      <web-ui-checkbox value="bacon">Bacon</web-ui-checkbox>
    </web-ui-checkbox-group>
  )
}
```

```vue
<template>
  <web-ui-checkbox-group name="toppings" :value="['cheese']" required disabled>
    <web-ui-checkbox value="cheese">Cheese</web-ui-checkbox>
    <web-ui-checkbox value="bacon">Bacon</web-ui-checkbox>
  </web-ui-checkbox-group>
</template>
```

## API

### Props

| Name              | Description                                                                                                              | Type                         | Default      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | ------------ |
| `name`            | Form field name; each selected item occupies a field of the same name.                                                   | `string`                     | `''`         |
| `disabled`        | Disables the whole group and pushes the disabled state down to the members; the group container exposes `aria-disabled`. | `boolean`                    | `false`      |
| `required`        | Required validation: blocks native submission while the group is empty.                                                  | `boolean`                    | `false`      |
| `direction`       | Layout direction of the members.                                                                                         | `'horizontal' \| 'vertical'` | `'vertical'` |
| `value`           | The currently selected set of values.                                                                                    | `string[]`                   | `[]`         |
| `aria-label`      | The group's accessible name.                                                                                             | `string \| null`             | `null`       |
| `aria-labelledby` | ID of the element that provides the group's accessible name.                                                             | `string \| undefined`        | -            |

### Events

| Name     | Description                                                                  |
| -------- | ---------------------------------------------------------------------------- |
| `input`  | Fired when the selected set changes; `currentTarget.value` is the new array. |
| `change` | Dispatched together with `input`, semantically representing a confirmation.  |

### Slots

| Name      | Description                                       |
| --------- | ------------------------------------------------- |
| `default` | The `<web-ui-checkbox>` members inside the group. |

### CSS Custom Properties

| Name                                  | Description                              | Default              |
| ------------------------------------- | ---------------------------------------- | -------------------- |
| `--wui-checkbox-group-vertical-gap`   | Gap between members in vertical layout   | `var(--wui-space-2)` |
| `--wui-checkbox-group-horizontal-gap` | Gap between members in horizontal layout | `var(--wui-space-4)` |

## FAQ

### How does the value attribute differ from the value property?

In HTML markup, the `value` attribute accepts a comma-separated string such as `value="apple,cherry"`. In JavaScript, reading `element.value` (including `event.currentTarget.value` inside `input` / `change` handlers) always returns a `string[]`.

### How do group-level disabled and invalid direction values behave?

Setting `disabled` on `<web-ui-checkbox-group>` disables all child checkboxes through an inherited effective state without mutating each child's own `disabled` attribute. Any `direction` value other than `horizontal` or `vertical` falls back to `vertical`.

### Where should I set the group gap tokens so they take effect?

Define `--wui-checkbox-group-vertical-gap` (vertical) or `--wui-checkbox-group-horizontal-gap` (horizontal) on `<web-ui-checkbox-group>` itself or on an ancestor inside the same `<web-ui-theme>` scope; overrides placed outside `<web-ui-theme>` do not reach the group:

```css
web-ui-checkbox-group {
  --wui-checkbox-group-vertical-gap: 16px;
}

web-ui-checkbox-group[direction='horizontal'] {
  --wui-checkbox-group-horizontal-gap: 20px;
}
```
