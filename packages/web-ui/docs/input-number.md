# Input Number

English | [简体中文](./input-number.CN.md)

Numeric input with decrease and increase buttons, supporting `min`, `max`, `step`, and `precision`.

## Samples

### Basic

Uncontrolled numeric inputs default to `0` and show `placeholder` when cleared during editing.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number aria-label="Basic number input"></web-ui-input-number>
      <web-ui-input-number value={12} aria-label="Initial value number input"></web-ui-input-number>
      <web-ui-input-number placeholder="pcs" value={0}></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number aria-label="Basic number input"></web-ui-input-number>
    <web-ui-input-number :value="12" aria-label="Initial value number input"></web-ui-input-number>
    <web-ui-input-number placeholder="pcs" :value="0"></web-ui-input-number>
  </div>
</template>
```

### Value range

Use `min`, `max`, and `step` to bound values and configure the increment size.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number value={5} min={0} max={10} aria-label="0 to 10"></web-ui-input-number>
      <web-ui-input-number value={20} min={0} max={100} step={5} aria-label="Step 5"></web-ui-input-number>
      <web-ui-input-number value={999} min={0} max={100} aria-label="Clamped out-of-range value"></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number :value="5" :min="0" :max="10" aria-label="0 to 10"></web-ui-input-number>
    <web-ui-input-number :value="20" :min="0" :max="100" :step="5" aria-label="Step 5"></web-ui-input-number>
    <web-ui-input-number :value="999" :min="0" :max="100" aria-label="Clamped out-of-range value"></web-ui-input-number>
  </div>
</template>
```

### Decimal precision

Use `precision` to control the number of decimal places kept when reading and committing values.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number
        value={1.5}
        precision={1}
        min={0}
        max={10}
        aria-label="1 decimal place"
      ></web-ui-input-number>
      <web-ui-input-number
        value={0.01}
        precision={2}
        step={0.01}
        min={0}
        max={1}
        aria-label="2 decimal places step 0.01"
      ></web-ui-input-number>
      <web-ui-input-number value={2.345} precision={2} aria-label="2 decimal places"></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number
      :value="1.5"
      :precision="1"
      :min="0"
      :max="10"
      aria-label="1 decimal place"
    ></web-ui-input-number>
    <web-ui-input-number
      :value="0.01"
      :precision="2"
      :step="0.01"
      :min="0"
      :max="1"
      aria-label="2 decimal places step 0.01"
    ></web-ui-input-number>
    <web-ui-input-number :value="2.345" :precision="2" aria-label="2 decimal places"></web-ui-input-number>
  </div>
</template>
```

### Controlled value and events

Listen to `input` for live controlled updates and `change` for committed updates.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [live, setLive] = useState(1)
  const [committed, setCommitted] = useState(1)

  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-input-number
        value={live}
        min={0}
        max={99}
        step={1}
        aria-label="Controlled number input"
        onInput={event => setLive(event.currentTarget.value)}
        onChange={event => setCommitted(event.currentTarget.value)}
      ></web-ui-input-number>
      <output className="text-sm text-(--wui-color-text-secondary)">
        Follows input: {live} · change, only at commit points: {committed}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-input-number
      :value="live"
      :min="0"
      :max="99"
      :step="1"
      aria-label="Controlled number input"
      @input="live = $event.currentTarget.value"
      @change="committed = $event.currentTarget.value"
    ></web-ui-input-number>
    <output class="text-sm text-(--wui-color-text-secondary)">
      Follows input: {{ live }} · change, only at commit points: {{ committed }}
    </output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const live = ref(1)
const committed = ref(1)
</script>
```

### Disabled and readonly

Compare `disabled` (blocks interaction and validation) with `readonly` (allows reading and copying while disabling stepping).

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number value={5} disabled aria-label="Disabled number input"></web-ui-input-number>
      <web-ui-input-number value={5} readonly aria-label="Readonly number input"></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number :value="5" disabled aria-label="Disabled number input"></web-ui-input-number>
    <web-ui-input-number :value="5" readonly aria-label="Readonly number input"></web-ui-input-number>
  </div>
</template>
```

### Form value

Integrate with native `<form>` submission, `required` validation, and `form.reset()`.

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')

  return (
    <form
      ref={formRef}
      className="flex flex-wrap items-center gap-4"
      onSubmit={event => {
        event.preventDefault()
        const fields: string[] = []
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === 'string') fields.push(`${name}=${value}`)
        }
        setSubmitted(fields.join(' · ') || '(no fields)')
      }}
    >
      <web-ui-input-number
        name="quantity"
        value={3}
        min={1}
        max={9}
        step={1}
        required
        aria-label="Quantity"
      ></web-ui-input-number>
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
    </form>
  )
}
```

```vue
<template>
  <form ref="form" class="flex flex-wrap items-center gap-4" @submit="onSubmit">
    <web-ui-input-number
      name="quantity"
      :value="3"
      :min="1"
      :max="9"
      :step="1"
      required
      aria-label="Quantity"
    ></web-ui-input-number>
    <web-ui-button type="submit">Submit</web-ui-button>
    <web-ui-button @click="reset">Reset</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">
      {{ submitted === '' ? 'Not submitted yet' : submitted }}
    </output>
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

### CSS variables

Adjust the control width with `--wui-input-number-width`.

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-full flex-wrap items-center gap-3">
      <web-ui-input-number
        value={12}
        className="max-w-full [--wui-input-number-width:280px]"
        aria-label="Wide number input"
      ></web-ui-input-number>
      <web-ui-input-number
        value={12}
        className="[--wui-input-number-width:120px]"
        aria-label="Narrow number input"
      ></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-full flex-wrap items-center gap-3">
    <web-ui-input-number
      :value="12"
      class="max-w-full [--wui-input-number-width:280px]"
      aria-label="Wide number input"
    ></web-ui-input-number>
    <web-ui-input-number
      :value="12"
      class="[--wui-input-number-width:120px]"
      aria-label="Narrow number input"
    ></web-ui-input-number>
  </div>
</template>
```

### Custom size

Scale the control height with `--wui-control-size`, which automatically sizes the step buttons and icons.

```tsx
export default function Demo() {
  return (
    <web-ui-input-number
      style={{ '--wui-control-size': '48px' }}
      aria-label="Custom height number input"
    ></web-ui-input-number>
  )
}
```

```vue
<template>
  <web-ui-input-number style="--wui-control-size: 48px" aria-label="Custom height number input"></web-ui-input-number>
</template>
```

### Variants

Switch surface appearance between `glass`, `secondary`, and `ghost` with `variant`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number variant="glass" value={12} aria-label="Glass variant"></web-ui-input-number>
      <web-ui-input-number variant="secondary" value={12} aria-label="Secondary variant"></web-ui-input-number>
      <web-ui-input-number variant="ghost" value={12} aria-label="Ghost variant"></web-ui-input-number>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number variant="glass" :value="12" aria-label="Glass variant"></web-ui-input-number>
    <web-ui-input-number variant="secondary" :value="12" aria-label="Secondary variant"></web-ui-input-number>
    <web-ui-input-number variant="ghost" :value="12" aria-label="Ghost variant"></web-ui-input-number>
  </div>
</template>
```

## API

### Props

| Name                  | Description                                                                                                              | Type                                | Default    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- | ---------- |
| `placeholder`         | Placeholder text; shown only when the content is cleared during editing.                                                 | `string`                            | `''`       |
| `variant`             | Surface variant: `glass`, `secondary` (soft gray fill with deeper stepper buttons), or `ghost` (transparent borderless). | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`  |
| `name`                | Form field name.                                                                                                         | `string`                            | `''`       |
| `disabled`            | Disabled state.                                                                                                          | `boolean`                           | `false`    |
| `readonly`            | Read-only state; the step buttons and the keyboard increment/decrement do not take effect.                               | `boolean`                           | `false`    |
| `required`            | Required validation.                                                                                                     | `boolean`                           | `false`    |
| `value`               | Current value, also the form submission value; an out-of-range write converges to a range endpoint.                      | `number`                            | `0`        |
| `min`                 | Minimum value.                                                                                                           | `number`                            | `0`        |
| `max`                 | Maximum value.                                                                                                           | `number`                            | `Infinity` |
| `step`                | Step size; when `precision` is not set explicitly, its decimal places decide the default normalization precision.        | `number`                            | `1`        |
| `precision`           | Normalizes to this value when set explicitly; when set to `null` or the attribute is removed, it is derived from `step`. | `number \| null`                    | `0`        |
| `aria-label`          | Accessible name of the input.                                                                                            | `string`                            | -          |
| `aria-labelledby`     | Accessible name reference, used to name the native input.                                                                | `string`                            | -          |
| `aria-decrease-label` | Accessible name of the decrease button; falls back to the built-in English copy (`Decrease`).                            | `string`                            | `''`       |
| `aria-increase-label` | Accessible name of the increase button; falls back to the built-in English copy (`Increase`).                            | `string`                            | `''`       |

### Events

| Name     | Description                                                                                                                   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `input`  | Fired on every keystroke and every step button click; the component has no clear button that could empty the value.           |
| `change` | Dispatched at commit points: the text blur commit and ArrowUp / ArrowDown. Clicking a step button does not dispatch this one. |

### CSS Custom Properties

| Name                       | Description                                   | Default                   |
| -------------------------- | --------------------------------------------- | ------------------------- |
| `--wui-input-number-width` | Input area width; there is no `full` variant. | `160px`                   |
| `--wui-color-caret`        | Text caret color.                             | `var(--wui-color-accent)` |

## FAQ

### Why does input-number have no empty value state?

`value` is always a number (default `0`), and out-of-range writes clamp to `min` / `max`. While editing, you can type an empty string, `1.`, or non-numeric text without changing `value` (`placeholder` appears when cleared); on blur, valid drafts commit and invalid or empty drafts restore the last committed value without dispatching `change`.

### How do precision and step interact?

`precision` applies when reading and committing steps rather than on assignment, so the order of `value` and `precision` does not matter. When `precision` is omitted or `null`, normalization precision is derived from the decimal places of `step`. Setting `precision` explicitly does not change `step` (for example, `precision=2` still steps by `1`).

### When do input and change fire?

`input` fires on every keystroke and every step button click. `change` fires only at commit points (blur after editing and ArrowUp / ArrowDown), not when clicking step buttons, so controlled setups should listen to `input` to avoid missing button clicks.

### How does native form validation work?

Validation covers `required`, `disabled`, and `readonly` (`valueMissing` blocks submission when cleared during editing). `min`, `max`, and `step` do not trigger native constraint validation because out-of-range values clamp at commit time and decimal steps are always accepted. `form.reset()` restores the initial value at mount.

### Does input-number support slots or focus methods?

No. Unlike `<web-ui-input>`, `web-ui-input-number` has no slots (child nodes are not rendered) and does not delegate `focus()`, `blur()`, or `select()` to the inner input. Focus state is reflected as the `focused` attribute on the host.

### How can I customize width and step button size?

Set `--wui-input-number-width` (default `160px`; there is no `full` prop), with `--wui-control-size` (`36px`) as the minimum width and height. Step buttons default to 5/6 of the control height and can be sized independently with `--wui-input-number-button-size`.
