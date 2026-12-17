# Segmented Trigger

English | [简体中文](./segmented-trigger.CN.md)

Individual option trigger used inside `<web-ui-segmented>`, displaying its default slot content for a given `value`.

## Samples

### Basic

Place `<web-ui-segmented-trigger>` items inside `<web-ui-segmented>` with matching `value` attributes.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('day')

  return (
    <web-ui-segmented value={view} aria-label="Time granularity" onInput={event => setView(event.currentTarget.value)}>
      <web-ui-segmented-trigger value="day">Day</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="week">Week</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="month">Month</web-ui-segmented-trigger>
    </web-ui-segmented>
  )
}
```

```vue
<template>
  <web-ui-segmented :value="view" aria-label="Time granularity" @input="view = $event.currentTarget.value">
    <web-ui-segmented-trigger value="day">Day</web-ui-segmented-trigger>
    <web-ui-segmented-trigger value="week">Week</web-ui-segmented-trigger>
    <web-ui-segmented-trigger value="month">Month</web-ui-segmented-trigger>
  </web-ui-segmented>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const view = ref('day')
</script>
```

### Individual disabling

Set `disabled` on a trigger to prevent selecting that option while keeping other options active.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('list')

  return (
    <web-ui-segmented value={view} aria-label="Time granularity" onInput={event => setView(event.currentTarget.value)}>
      <web-ui-segmented-trigger value="list">List</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="grid" disabled>
        Grid
      </web-ui-segmented-trigger>
    </web-ui-segmented>
  )
}
```

```vue
<template>
  <web-ui-segmented :value="view" aria-label="Time granularity" @input="view = $event.currentTarget.value">
    <web-ui-segmented-trigger value="list">List</web-ui-segmented-trigger>
    <web-ui-segmented-trigger value="grid" disabled>Grid</web-ui-segmented-trigger>
  </web-ui-segmented>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const view = ref('list')
</script>
```

## API

### Props

| Name         | Description                                                                                                                          | Type             | Default |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | ------- |
| `value`      | Segment value.                                                                                                                       | `string`         | `''`    |
| `checked`    | Currently selected; written back by the parent segmented, and setting it alone does not notify the parent.                           | `boolean`        | `false` |
| `disabled`   | Disables this trigger individually.                                                                                                  | `boolean`        | `false` |
| `aria-label` | Accessible name; required when the slot contains only an icon. It is forwarded to the `role="option"` element inside the shadow DOM. | `string \| null` | `null`  |

### Events

| Name     | Description                                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `change` | Dispatched when a click or Enter / Space activates a trigger that is not selected; not dispatched when it is already current. The event carries no `detail`. |

### Slots

| Name      | Description                                                                             |
| --------- | --------------------------------------------------------------------------------------- |
| `default` | Button content; the trigger has no label attribute, so this content is all it displays. |

### CSS Custom Properties

| Name                                    | Description                | Default                          |
| --------------------------------------- | -------------------------- | -------------------------------- |
| `--wui-segmented-trigger-px`            | Horizontal padding         | `12px`                           |
| `--wui-segmented-trigger-bg-hover`      | Trigger hover background   | `--wui-color-state-layer-hover`  |
| `--wui-segmented-trigger-bg-active`     | Trigger pressed background | `--wui-color-state-layer-active` |
| `--wui-segmented-trigger-color-checked` | Checked trigger text color | `--wui-color-text`               |

## FAQ

### How does the change event behave inside vs. outside web-ui-segmented?

Inside `<web-ui-segmented>`, clicking or pressing Enter / Space on an unselected trigger dispatches a non-bubbling `change` event consumed by the parent, which then dispatches a single group-level `input` and `change` event. Outside a group, `change` bubbles across the component boundary.

### Does segmented-trigger handle checked state or form submission itself?

No. The parent `<web-ui-segmented>` writes `checked` back based on its `value` (setting `checked` directly on a trigger does not notify the parent) and handles all `<form>` submission.
