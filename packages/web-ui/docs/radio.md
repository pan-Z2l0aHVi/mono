# Radio

English | [简体中文](./radio.CN.md)

Single radio button control for selecting one option, typically paired with `<web-ui-radio-group>` to manage mutual exclusion.

## Samples

### Basic

When used standalone, manage the selected value in page state and bind `checked` on each radio.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [plan, setPlan] = useState('basic')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-radio checked={plan === 'basic'} onChange={() => setPlan('basic')}>
        Basic
      </web-ui-radio>
      <web-ui-radio checked={plan === 'pro'} onChange={() => setPlan('pro')}>
        Pro
      </web-ui-radio>
      <output className="text-sm text-(--wui-color-text-secondary)">Current plan: {plan}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-radio :checked="plan === 'basic'" @change="plan = 'basic'">Basic</web-ui-radio>
    <web-ui-radio :checked="plan === 'pro'" @change="plan = 'pro'">Pro</web-ui-radio>
    <output class="text-sm text-(--wui-color-text-secondary)">Current plan: {{ plan }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const plan = ref('basic')
</script>
```

### Disabled

Use `disabled` to prevent interaction on individual radio items while preserving their checked appearance.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-radio checked disabled>
        Enterprise (selected, disabled)
      </web-ui-radio>
      <web-ui-radio disabled>Ultimate (disabled)</web-ui-radio>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-radio :checked="true" disabled>Enterprise (selected, disabled)</web-ui-radio>
    <web-ui-radio disabled>Ultimate (disabled)</web-ui-radio>
  </div>
</template>
```

### Form value

Submit the selected radio's `name` and `value` through a native `<form>` and restore state on reset.

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')
  const [size, setSize] = useState('m')

  return (
    <form
      ref={formRef}
      className="flex flex-col items-start gap-3"
      onSubmit={event => {
        event.preventDefault()
        const fields: string[] = []
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === 'string') fields.push(`${name}=${value}`)
        }
        setSubmitted(fields.join(' · '))
      }}
    >
      <web-ui-radio name="size" value="s" checked={size === 's'} onChange={() => setSize('s')}>
        Small
      </web-ui-radio>
      <web-ui-radio name="size" value="m" checked={size === 'm'} onChange={() => setSize('m')}>
        Medium
      </web-ui-radio>
      <web-ui-radio name="size" value="l" checked={size === 'l'} onChange={() => setSize('l')}>
        Large
      </web-ui-radio>
      <div className="flex items-center gap-3">
        <web-ui-button type="submit">Submit</web-ui-button>
        <web-ui-button
          onClick={() => {
            formRef.current?.reset()
            setSubmitted('')
            setSize('m')
          }}
        >
          Reset
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">
          {submitted === '' ? 'Not submitted yet' : submitted}
        </output>
      </div>
    </form>
  )
}
```

```vue
<template>
  <form ref="form" class="flex flex-col items-start gap-3" @submit="onSubmit">
    <web-ui-radio name="size" value="s" :checked="size === 's'" @change="size = 's'">Small</web-ui-radio>
    <web-ui-radio name="size" value="m" :checked="size === 'm'" @change="size = 'm'">Medium</web-ui-radio>
    <web-ui-radio name="size" value="l" :checked="size === 'l'" @change="size = 'l'">Large</web-ui-radio>
    <div class="flex items-center gap-3">
      <web-ui-button type="submit">Submit</web-ui-button>
      <web-ui-button @click="reset">Reset</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">
        {{ submitted === '' ? 'Not submitted yet' : submitted }}
      </output>
    </div>
  </form>
</template>

<script setup lang="ts">
import { useTemplateRef, ref } from 'vue'

const submitted = ref('')
const size = ref('m')
const form = useTemplateRef('form')

function onSubmit(event: Event) {
  event.preventDefault()
  const fields: string[] = []
  for (const [name, value] of new FormData(event.currentTarget as HTMLFormElement)) {
    if (typeof value === 'string') fields.push(`${name}=${value}`)
  }
  submitted.value = fields.join(' · ')
}

function reset() {
  form.value?.reset()
  submitted.value = ''
  size.value = 'm'
}
</script>
```

## API

### Props

| Name       | Description                         | Type      | Default |
| ---------- | ----------------------------------- | --------- | ------- |
| `checked`  | Selected state.                     | `boolean` | `false` |
| `value`    | Form value submitted when selected. | `string`  | `''`    |
| `name`     | Form field name.                    | `string`  | `''`    |
| `disabled` | Disabled state.                     | `boolean` | `false` |
| `required` | Required validation.                | `boolean` | `false` |

### Events

| Name     | Description                                                                                                      |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| `input`  | Dispatched when the user picks this item: a click, or Enter / Space; not dispatched when it is already selected. |
| `change` | Dispatched together with `input` in the same user interaction.                                                   |

### Slots

| Name      | Description                                                                    |
| --------- | ------------------------------------------------------------------------------ |
| `default` | Label text; when empty, the gap between the indicator and the label collapses. |

## FAQ

### Why does clicking a standalone radio not uncheck siblings or deselect itself?

A radio control only transitions to selected; clicking an already selected radio does not deselect itself or siblings with the same `name`. Wrap radios in `<web-ui-radio-group>` to get automatic single selection, arrow-key navigation, and unified form handling.

### How do events, form submission, and required differ inside vs. outside a radio group?

Standalone, a selected radio enters `FormData` with its `name` and `value` (defaulting to `'on'` when `value` is empty), dispatches `input` and `change`, and enforces `required` (`valueMissing`). Inside `<web-ui-radio-group>`, individual radios do not dispatch events outward or validate independently—the group handles form submission, validation, and unified `input` / `change` events.

### Where are ARIA attributes placed?

`role="radio"`, `aria-checked`, `aria-disabled`, and `tabindex` live on the interactive element inside the shadow DOM rather than the host, and Enter / Space activates it from the keyboard.

### How do I customize the radio indicator size?

The indicator takes its width and height from `--wui-selection-control-size`, and its inner dot defaults to one third of that size (overridable via `--wui-radio-dot-size`); the indicator-to-label gap is tunable via `--wui-selection-control-gap` (default `8px`). When the default slot is empty, the gap between the indicator and label collapses automatically.
