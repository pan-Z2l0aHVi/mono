# Checkbox

English | [简体中文](./checkbox.CN.md)

A form-associated checkbox that toggles via pointer click, Enter, or Space and submits its `value` to `FormData` when checked.

## Samples

### Basic

Bind `checked` and listen to `change` (or `input`) to manage checkbox state, with the label in the default slot.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [channels, setChannels] = useState(['email'])

  function toggle(channel: string) {
    setChannels(current =>
      current.includes(channel) ? current.filter(item => item !== channel) : [...current, channel]
    )
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-checkbox checked={channels.includes('email')} onChange={() => toggle('email')}>
        Email notifications
      </web-ui-checkbox>
      <web-ui-checkbox checked={channels.includes('sms')} onChange={() => toggle('sms')}>
        SMS notifications
      </web-ui-checkbox>
      <output className="text-sm text-(--wui-color-text-secondary)">
        Selected: {channels.join(', ') || 'nothing selected yet'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-checkbox :checked="channels.includes('email')" @change="toggle('email')">
      Email notifications
    </web-ui-checkbox>
    <web-ui-checkbox :checked="channels.includes('sms')" @change="toggle('sms')">SMS notifications</web-ui-checkbox>
    <output class="text-sm text-(--wui-color-text-secondary)"
      >Selected: {{ channels.join(', ') || 'nothing selected yet' }}</output
    >
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const channels = ref(['email'])

function toggle(channel: string) {
  channels.value = channels.value.includes(channel)
    ? channels.value.filter(item => item !== channel)
    : [...channels.value, channel]
}
</script>
```

### Disabled

Set `disabled` to prevent toggling and skip form validation.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-checkbox checked disabled>
        Email notifications (checked, disabled)
      </web-ui-checkbox>
      <web-ui-checkbox disabled>SMS notifications (disabled)</web-ui-checkbox>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-checkbox :checked="true" disabled>Email notifications (checked, disabled)</web-ui-checkbox>
    <web-ui-checkbox disabled>SMS notifications (disabled)</web-ui-checkbox>
  </div>
</template>
```

### Form value

Set `name`, `value`, and `required` to participate in native `<form>` submission, reset, and validation.

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')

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
      <web-ui-checkbox name="channel" value="email">
        Email
      </web-ui-checkbox>
      <web-ui-checkbox name="channel" value="sms">
        SMS
      </web-ui-checkbox>
      <web-ui-checkbox name="agreement" value="yes" required>
        I have read and agree to the terms of service
      </web-ui-checkbox>
      <div className="flex items-center gap-3">
        <web-ui-button type="submit">Submit</web-ui-button>
        <web-ui-button
          onClick={() => {
            formRef.current?.reset()
            setSubmitted('')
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
    <web-ui-checkbox name="channel" value="email">Email</web-ui-checkbox>
    <web-ui-checkbox name="channel" value="sms">SMS</web-ui-checkbox>
    <web-ui-checkbox name="agreement" value="yes" required>
      I have read and agree to the terms of service
    </web-ui-checkbox>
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
}
</script>
```

## API

### Props

| Name       | Description                        | Type      | Default |
| ---------- | ---------------------------------- | --------- | ------- |
| `checked`  | Checked state.                     | `boolean` | `false` |
| `value`    | Form value submitted when checked. | `string`  | `''`    |
| `name`     | Form field name.                   | `string`  | `''`    |
| `disabled` | Disabled state.                    | `boolean` | `false` |
| `required` | Required validation.               | `boolean` | `false` |

### Events

| Name     | Description                                                               |
| -------- | ------------------------------------------------------------------------- |
| `input`  | Fired when the user toggles the checked state: a click, or Enter / Space. |
| `change` | Dispatched together with `input` in the same user action.                 |

### Slots

| Name      | Description                                                                     |
| --------- | ------------------------------------------------------------------------------- |
| `default` | Label text; when empty, the gap between the indicator and the label is removed. |

## FAQ

### How does checkbox submit values to FormData?

Unchecked checkboxes are omitted from `FormData`. When checked, an empty `value` defaults to `'on'` (matching native HTML checkboxes). To collect multiple checkboxes as a single `string[]` with unified events, group-level disabling, and validation, wrap them in `<web-ui-checkbox-group>`.

### Why do child checkboxes inside a checkbox group not fire their own events?

When `<web-ui-checkbox>` is inside `<web-ui-checkbox-group>`, member-level `input` and `change` events are not forwarded outside the group. Instead, `<web-ui-checkbox-group>` dispatches a single pair of `input` / `change` events on the group host.

### How do I hide the label visually without breaking accessibility or leaving extra spacing?

When the `default` slot has zero rendered width—either empty or containing only a visually hidden label such as an `.sr-only` `<span>`—the gap between the indicator and label collapses automatically. Avoid hiding the label with `display: none`, which removes the accessible name from the accessibility tree.

### How do I customize the indicator size, border radius, check icon, and animation?

Set `--wui-selection-control-size` (default `18px`) for the indicator dimensions, `--wui-selection-control-gap` (default `8px`) for the indicator-to-label gap, `--wui-checkbox-radius` (default `6px`, e.g. `9999px` for a circular indicator) for the corner radius, and `--wui-checkbox-icon-size` to size the check mark independently of the box. Setting `motion="reduced"` disables the draw/retract check animation so states switch immediately; controls that mount already checked render statically.
