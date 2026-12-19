# Input

English | [简体中文](./input.CN.md)

A text input with native `<form>` integration, optional clear button, `prefix`/`suffix` slots, and multiple surface variants.

## Samples

### Basic

Use `placeholder` and `value` for uncontrolled or initial text input.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input placeholder="Enter a nickname"></web-ui-input>
      <web-ui-input aria-label="Filled nickname" value="web-ui"></web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input placeholder="Enter a nickname"></web-ui-input>
    <web-ui-input aria-label="Filled nickname" value="web-ui"></web-ui-input>
  </div>
</template>
```

### Input types

Pass standard HTML `type` values (such as `text`, `password`, or `email`) directly to the inner native input.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input type="text" placeholder="Text"></web-ui-input>
      <web-ui-input type="password" placeholder="Password"></web-ui-input>
      <web-ui-input type="email" placeholder="Email"></web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input type="text" placeholder="Text"></web-ui-input>
    <web-ui-input type="password" placeholder="Password"></web-ui-input>
    <web-ui-input type="email" placeholder="Email"></web-ui-input>
  </div>
</template>
```

### Prefix and suffix

Add icons or text on either side with the `prefix` and `suffix` slots; empty slots collapse without leaving gaps.

```tsx
import { lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input aria-label="Search" clearable placeholder="Search components">
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
      </web-ui-input>
      <web-ui-input aria-label="Website" value="web-ui">
        <span slot="prefix">www.</span>
        <span slot="suffix">.com</span>
      </web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input aria-label="Search" clearable placeholder="Search components">
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
    </web-ui-input>
    <web-ui-input aria-label="Website" value="web-ui">
      <span slot="prefix">www.</span>
      <span slot="suffix">.com</span>
    </web-ui-input>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/web-ui/icons'
</script>
```

### Clear button

Enable `clearable` to show a clear button when non-empty and editable, and `full` to stretch across the parent width.

```tsx
export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-input full clearable aria-label="Clearable value" value="web-ui"></web-ui-input>
      <web-ui-input full clearable placeholder="No content yet, so there is no clear button"></web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-input full clearable aria-label="Clearable value" value="web-ui"></web-ui-input>
    <web-ui-input full clearable placeholder="No content yet, so there is no clear button"></web-ui-input>
  </div>
</template>
```

### Disabled and readonly

`disabled` blocks editing and dims the control, while `readonly` allows selecting and copying but hides the clear button.

```tsx
import { lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input disabled placeholder="Disabled"></web-ui-input>
      <web-ui-input disabled aria-label="Disabled input with a value" value="Disabled with a value"></web-ui-input>
      <web-ui-input readonly clearable aria-label="Readonly input" value="Readonly: can select and copy, cannot edit">
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
      </web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input disabled placeholder="Disabled"></web-ui-input>
    <web-ui-input disabled aria-label="Disabled input with a value" value="Disabled with a value"></web-ui-input>
    <web-ui-input readonly clearable aria-label="Readonly input" value="Readonly: can select and copy, cannot edit">
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
    </web-ui-input>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/web-ui/icons'
</script>
```

### Variants

Choose `variant` from `glass` (default), `secondary` (soft gray fill), or `ghost` (borderless transparent).

```tsx
import { lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input variant="glass" placeholder="Glass (default)"></web-ui-input>
      <web-ui-input variant="secondary" placeholder="Secondary filled"></web-ui-input>
      <web-ui-input variant="ghost" placeholder="Ghost borderless"></web-ui-input>
      <web-ui-input variant="secondary" aria-label="Search" placeholder="Secondary with an icon">
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
      </web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input variant="glass" placeholder="Glass (default)"></web-ui-input>
    <web-ui-input variant="secondary" placeholder="Secondary filled"></web-ui-input>
    <web-ui-input variant="ghost" placeholder="Ghost borderless"></web-ui-input>
    <web-ui-input variant="secondary" aria-label="Search" placeholder="Secondary with an icon">
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
    </web-ui-input>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/web-ui/icons'
</script>
```

### Controlled value and events

Listen to `input` for every keystroke and `change` for committed blur changes, reading the value from `event.currentTarget.value`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [value, setValue] = useState('')
  const [committed, setCommitted] = useState('')

  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-input
        full
        clearable
        value={value}
        placeholder="Commits on blur after typing"
        onInput={event => setValue(event.currentTarget.value)}
        onChange={event => setCommitted(event.currentTarget.value)}
      ></web-ui-input>
      <output className="text-sm text-(--wui-color-text-secondary)">
        input: {value || '(empty)'} / change: {committed || '(not committed)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-input
      full
      clearable
      :value="value"
      placeholder="Commits on blur after typing"
      @input="value = $event.currentTarget.value"
      @change="committed = $event.currentTarget.value"
    ></web-ui-input>
    <output class="text-sm text-(--wui-color-text-secondary)">
      input: {{ value || '(empty)' }} / change: {{ committed || '(not committed)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const value = ref('')
const committed = ref('')
</script>
```

### Form value

Integrates with native `<form>` submission, `required`/`email` constraint validation, and `form.reset()`.

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')

  return (
    <form
      ref={formRef}
      className="flex w-full flex-col items-start gap-3"
      onSubmit={event => {
        event.preventDefault()
        const fields: string[] = []
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === 'string') fields.push(`${name}=${value}`)
        }
        setSubmitted(fields.join(' · ') || '(no fields)')
      }}
    >
      <web-ui-input name="nickname" required placeholder="Nickname (required)"></web-ui-input>
      <web-ui-input
        name="email"
        type="email"
        placeholder="Email (optional, but must be well-formed if filled)"
      ></web-ui-input>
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
  <form ref="form" class="flex w-full flex-col items-start gap-3" @submit="onSubmit">
    <web-ui-input name="nickname" required placeholder="Nickname (required)"></web-ui-input>
    <web-ui-input
      name="email"
      type="email"
      placeholder="Email (optional, but must be well-formed if filled)"
    ></web-ui-input>
    <div class="flex items-center gap-3">
      <web-ui-button type="submit">Submit</web-ui-button>
      <web-ui-button @click="reset">Reset</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">{{
        submitted === '' ? 'Not submitted yet' : submitted
      }}</output>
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
  submitted.value = fields.join(' · ') || '(no fields)'
}

function reset() {
  form.value?.reset()
  submitted.value = ''
}
</script>
```

### Focus and select all

Call `focus()`, `select()`, or `blur()` on the element to control the inner native input programmatically.

```tsx
import type { WebUiInput } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiInput>(null)

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input aria-label="Input to focus" ref={fieldRef} value="Hand focus to it"></web-ui-input>
      <web-ui-button onClick={() => fieldRef.current?.focus()}>Focus</web-ui-button>
      <web-ui-button onClick={() => fieldRef.current?.select()}>Select all</web-ui-button>
      <web-ui-button onClick={() => fieldRef.current?.blur()}>Blur</web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input aria-label="Input to focus" ref="field" value="Hand focus to it"></web-ui-input>
    <web-ui-button @click="field?.focus()">Focus</web-ui-button>
    <web-ui-button @click="field?.select()">Select all</web-ui-button>
    <web-ui-button @click="field?.blur()">Blur</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import type { WebUiInput } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiInput>('field')
</script>
```

### CSS variables

Customize default width and clear button color via `--wui-input-width` and `--wui-input-clear-color`.

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-full flex-wrap items-center gap-3">
      <web-ui-input
        clearable
        aria-label="Wider input"
        value="One step wider, clear color set to danger"
        className="max-w-full [--wui-input-width:280px] [--wui-input-clear-color:var(--wui-color-danger)]"
      ></web-ui-input>
      <web-ui-input
        clearable
        aria-label="Narrower input"
        value="One step narrower"
        className="[--wui-input-width:120px]"
      ></web-ui-input>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-full flex-wrap items-center gap-3">
    <web-ui-input
      clearable
      aria-label="Wider input"
      value="One step wider, clear color set to danger"
      class="max-w-full [--wui-input-width:280px] [--wui-input-clear-color:var(--wui-color-danger)]"
    ></web-ui-input>
    <web-ui-input
      clearable
      aria-label="Narrower input"
      value="One step narrower"
      class="[--wui-input-width:120px]"
    ></web-ui-input>
  </div>
</template>
```

### Custom size

Set `--wui-input-clear-size` (default `20px`) to resize the clear button and its icon proportionally.

```tsx
export default function Demo() {
  return (
    <web-ui-input clearable value="Hello" aria-label="Text" style={{ '--wui-input-clear-size': '24px' }}></web-ui-input>
  )
}
```

```vue
<template>
  <web-ui-input clearable value="Hello" aria-label="Text" style="--wui-input-clear-size: 24px"></web-ui-input>
</template>
```

## API

### Props

| Name               | Description                                                                                                                           | Type                                | Default   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | --------- |
| `type`             | HTML input type, forwarded to the native input inside.                                                                                | `string`                            | `'text'`  |
| `placeholder`      | Placeholder text.                                                                                                                     | `string`                            | `''`      |
| `autocomplete`     | Browser autofill hint forwarded to the native input; empty leaves the attribute unset.                                                | `string`                            | `''`      |
| `name`             | Form field name.                                                                                                                      | `string`                            | `''`      |
| `disabled`         | Disabled state.                                                                                                                       | `boolean`                           | `false`   |
| `readonly`         | Readonly state.                                                                                                                       | `boolean`                           | `false`   |
| `required`         | Required validation.                                                                                                                  | `boolean`                           | `false`   |
| `clearable`        | Shows the clear button when there is a value and neither `disabled` nor `readonly` is set.                                            | `boolean`                           | `false`   |
| `aria-clear-label` | Accessible name of the clear button; falls back to the built-in English copy (`Clear`).                                               | `string`                            | `''`      |
| `full`             | Fills the parent's width.                                                                                                             | `boolean`                           | `false`   |
| `variant`          | Surface variant: `glass`, `secondary` (soft gray fill), or `ghost` (transparent borderless while keeping padding and the focus ring). | `'glass' \| 'secondary' \| 'ghost'` | `'glass'` |
| `aria-label`       | Accessible label.                                                                                                                     | `string \| null`                    | `null`    |
| `value`            | Input value, also the form-submitted value.                                                                                           | `string`                            | `''`      |

### Events

| Name     | Description                                                                                                                                                |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `input`  | Dispatched on every input; also dispatched together when the clear button empties the value.                                                               |
| `change` | Forwarded once by the inner native control when the value has changed and focus is lost; also dispatched together when the clear button empties the value. |
| `focus`  | The inner native control's `focus`, composed but not bubbling: listen on the host in the capture phase.                                                    |
| `blur`   | The inner native control's `blur`, on the same path as `focus`.                                                                                            |

### Slots

| Name     | Description                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------ |
| `prefix` | Icon or text to the left of the input area; an empty slot collapses entirely and takes no space. |
| `suffix` | Icon or text to the right of the input area; the clear button is drawn before it.                |

### Methods

| Name              | Description                                                                            |
| ----------------- | -------------------------------------------------------------------------------------- |
| `focus(options?)` | Focuses the inner native input; no effect when `disabled`.                             |
| `blur()`          | Blurs the inner native input.                                                          |
| `select()`        | Selects the current value; no effect when `disabled`, still available when `readonly`. |

### CSS Custom Properties

| Name                      | Description                                                | Default                          |
| ------------------------- | ---------------------------------------------------------- | -------------------------------- |
| `--wui-input-width`       | Input area width; taken over by `100%` when `full` is set. | `200px`                          |
| `--wui-input-clear-color` | Clear button color.                                        | `var(--wui-color-text-tertiary)` |
| `--wui-color-caret`       | Text caret color.                                          | `var(--wui-color-accent)`        |

## FAQ

### How do input, change, focus, and blur events work?

`input` fires on every keystroke and bubbles across shadow boundaries, while `change` is re-dispatched as a composed event when the value changes on blur. Clicking the clear button dispatches both `input` and `change` together so listeners that only handle `change` (such as `v-model.lazy`) still receive the update. `focus` and `blur` are composed but do not bubble—listen for them on the host in the capture phase.

### How do disabled, readonly, and form validation interact?

`disabled` (or an ancestor `<fieldset disabled>`) and `readonly` both withdraw the control from native form validation, so an empty `required` field does not block submission while disabled or readonly. Both also hide the `clearable` button, and `form.reset()` restores the mount-time value.

### Why is there an unexpected gap next to a hidden prefix or suffix node?

A `prefix` or `suffix` slot collapses only when no nodes are assigned to it. Assigning a node styled with `display: none` still counts as assigned content and preserves the slot gap—conditionally omit the slotted element instead.

### How do I build a collapsible toolbar search input with clickable sibling controls?

Use `bindExpandingField({ close, onEscapeClose? })` (imported from `@greypan/web-ui` or `@greypan/web-ui/expanding-field`) and connect the input and its controls container with `attachField()` and `attachControls()`. It keeps the field open and restores focus when clicking sibling controls, closes when focus leaves the container or enters an external overlay, and handles `Escape`.

### Why is the font size at least 16px on touch devices?

On coarse-pointer devices, `<web-ui-input>` floors text size at `16px` (even if `--wui-font-size` is smaller) to prevent iOS Safari from auto-zooming the page on focus.
