# Radio Group

English | [简体中文](./radio-group.CN.md)

Container for a group of `<web-ui-radio>` controls that manages single selection, keyboard navigation, and group-level form submission and validation.

## Samples

### Single radio group

Control the group's selected `value` and update it on `input`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [size, setSize] = useState('m')

  return (
    <web-ui-radio-group name="size" value={size} onInput={event => setSize(event.currentTarget.value)}>
      <web-ui-radio value="s">Small</web-ui-radio>
      <web-ui-radio value="m">Medium</web-ui-radio>
      <web-ui-radio value="l">Large</web-ui-radio>
    </web-ui-radio-group>
  )
}
```

```vue
<template>
  <web-ui-radio-group name="size" :value="size" @input="onInput">
    <web-ui-radio value="s">Small</web-ui-radio>
    <web-ui-radio value="m">Medium</web-ui-radio>
    <web-ui-radio value="l">Large</web-ui-radio>
  </web-ui-radio-group>
</template>

<script setup lang="ts">
import type { WebUiEvent, WebUiRadioGroup } from '@greypan/web-ui'
import { ref } from 'vue'

const size = ref('m')

function onInput(event: WebUiEvent<WebUiRadioGroup, 'input'>) {
  size.value = event.currentTarget.value
}
</script>
```

### Direction

Arrange radio members vertically (default) or horizontally with `direction`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap gap-8">
      <div className="flex flex-col gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">direction: vertical (default)</span>
        <web-ui-radio-group value="s">
          <web-ui-radio value="s">Small</web-ui-radio>
          <web-ui-radio value="m">Medium</web-ui-radio>
        </web-ui-radio-group>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">direction: horizontal</span>
        <web-ui-radio-group direction="horizontal" value="s">
          <web-ui-radio value="s">Small</web-ui-radio>
          <web-ui-radio value="m">Medium</web-ui-radio>
        </web-ui-radio-group>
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
      <web-ui-radio-group value="s">
        <web-ui-radio value="s">Small</web-ui-radio>
        <web-ui-radio value="m">Medium</web-ui-radio>
      </web-ui-radio-group>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">direction: horizontal</span>
      <web-ui-radio-group direction="horizontal" value="s">
        <web-ui-radio value="s">Small</web-ui-radio>
        <web-ui-radio value="m">Medium</web-ui-radio>
      </web-ui-radio-group>
    </div>
  </div>
</template>
```

### Member gap

Vertical spacing is controlled by `--wui-radio-group-vertical-gap` (default `var(--wui-space-2)`, `8px`). Horizontal spacing is controlled by `--wui-radio-group-horizontal-gap` (default `var(--wui-space-4)`, `16px`, wider than the `8px` internal gap between circle and label so adjacent circles stay visually paired with their own labels). Override either token to tune that direction.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-6">
      <web-ui-radio-group direction="horizontal" value="s">
        <web-ui-radio value="s">Small</web-ui-radio>
        <web-ui-radio value="m">Medium</web-ui-radio>
        <web-ui-radio value="l">Large</web-ui-radio>
      </web-ui-radio-group>

      <web-ui-radio-group direction="horizontal" className="[--wui-radio-group-horizontal-gap:24px]" value="s">
        <web-ui-radio value="s">Small</web-ui-radio>
        <web-ui-radio value="m">Medium</web-ui-radio>
        <web-ui-radio value="l">Large</web-ui-radio>
      </web-ui-radio-group>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-6">
    <web-ui-radio-group direction="horizontal" value="s">
      <web-ui-radio value="s">Small</web-ui-radio>
      <web-ui-radio value="m">Medium</web-ui-radio>
      <web-ui-radio value="l">Large</web-ui-radio>
    </web-ui-radio-group>

    <web-ui-radio-group direction="horizontal" class="[--wui-radio-group-horizontal-gap:24px]" value="s">
      <web-ui-radio value="s">Small</web-ui-radio>
      <web-ui-radio value="m">Medium</web-ui-radio>
      <web-ui-radio value="l">Large</web-ui-radio>
    </web-ui-radio-group>
  </div>
</template>
```

### Group-level disabled and required

Apply `disabled` and `required` on the group to control all members and form validation together.

```tsx
export default function Demo() {
  return (
    <web-ui-radio-group name="plan" value="basic" required disabled>
      <web-ui-radio value="basic">Basic</web-ui-radio>
      <web-ui-radio value="pro">Pro</web-ui-radio>
    </web-ui-radio-group>
  )
}
```

```vue
<template>
  <web-ui-radio-group name="plan" value="basic" required disabled>
    <web-ui-radio value="basic">Basic</web-ui-radio>
    <web-ui-radio value="pro">Pro</web-ui-radio>
  </web-ui-radio-group>
</template>
```

## API

### Props

| Name              | Description                                                                                                              | Type                         | Default      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | ------------ |
| `name`            | Form field name.                                                                                                         | `string`                     | `''`         |
| `disabled`        | Disables the whole group and pushes the disabled state down to the members; the group container exposes `aria-disabled`. | `boolean`                    | `false`      |
| `required`        | Required validation: blocks native submission while the group has no value; the group container exposes `aria-required`. | `boolean`                    | `false`      |
| `direction`       | Layout direction of the members, also the group container's `aria-orientation`.                                          | `'horizontal' \| 'vertical'` | `'vertical'` |
| `value`           | The currently selected value, and the single source of the members' selected state.                                      | `string`                     | `''`         |
| `aria-label`      | The group's accessible name.                                                                                             | `string \| null`             | `null`       |
| `aria-labelledby` | ID of the element that provides the group's accessible name.                                                             | `string \| undefined`        | -            |

### Events

| Name     | Description                                                                 |
| -------- | --------------------------------------------------------------------------- |
| `input`  | Fired when the selection changes; `currentTarget.value` is the new value.   |
| `change` | Dispatched together with `input`, semantically representing a confirmation. |

### Slots

| Name      | Description                                    |
| --------- | ---------------------------------------------- |
| `default` | The `<web-ui-radio>` members inside the group. |

### CSS Custom Properties

| Name                               | Description                              | Default              |
| ---------------------------------- | ---------------------------------------- | -------------------- |
| `--wui-radio-group-vertical-gap`   | Gap between members in vertical layout   | `var(--wui-space-2)` |
| `--wui-radio-group-horizontal-gap` | Gap between members in horizontal layout | `var(--wui-space-4)` |

## FAQ

### How does keyboard navigation work inside a radio group?

Tab lands on the selected member (or the first enabled member if nothing is selected), and only that member is a tab stop in the group. All four arrow keys cycle focus and selection immediately across enabled members (left and right swap under RTL), while `Home` and `End` select the first and last enabled member.

### How do name, disabled, and required behave on group members?

A member's own `name` does not take part in form submission; the submitted field name comes from the group's `name`. Setting `disabled` on the group applies an inherited disabled state without rewriting each child's own `disabled` attribute, and `required` blocks native form submission while the group has no value.

### What ARIA attributes does radio-group expose?

The container provides `radiogroup` semantics, mirrors `direction` to `aria-orientation` (invalid values fall back to `vertical`), and exposes `aria-disabled` and `aria-required`. Provide an accessible name with `aria-label` or `aria-labelledby`.

### Where should I set the group gap tokens?

Set `--wui-radio-group-vertical-gap` (vertical) or `--wui-radio-group-horizontal-gap` (horizontal) on the `web-ui-radio-group` element itself or an ancestor within the same `<web-ui-theme>` scope; overrides written outside the theme host do not reach the group. The vertical default resolves through `--wui-space-2` (`8px`); the horizontal default resolves through `--wui-space-4` (`16px`).

```css
web-ui-radio-group {
  --wui-radio-group-vertical-gap: 16px;
}

web-ui-radio-group[direction='horizontal'] {
  --wui-radio-group-horizontal-gap: 20px;
}
```
