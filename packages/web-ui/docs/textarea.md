# Textarea

English | [简体中文](./textarea.CN.md)

A multiline text input supporting autosize, a clear button, prefix/suffix slots, variants, and form validation.

## Samples

### Basic

Configures initial visible height with `rows` and empty-state hint with `placeholder`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col gap-3">
      <web-ui-textarea placeholder="Three rows by default"></web-ui-textarea>
      <web-ui-textarea rows={6} placeholder="Six rows tall"></web-ui-textarea>
      <web-ui-textarea aria-label="Filled multiline text" rows={3} value="Content already written"></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <web-ui-textarea placeholder="Three rows by default"></web-ui-textarea>
    <web-ui-textarea :rows="6" placeholder="Six rows tall"></web-ui-textarea>
    <web-ui-textarea aria-label="Filled multiline text" :rows="3" value="Content already written"></web-ui-textarea>
  </div>
</template>
```

### Autosize

Grows height automatically with `autosize` and caps height using `max-height`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col gap-3">
      <web-ui-textarea
        autosize
        full
        placeholder="Type multiple lines; the height grows with the content"
      ></web-ui-textarea>
      <web-ui-textarea
        autosize
        full
        max-height={120}
        placeholder="Scrolls inside the box beyond 120px"
      ></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <web-ui-textarea
      autosize
      full
      placeholder="Type multiple lines; the height grows with the content"
    ></web-ui-textarea>
    <web-ui-textarea
      autosize
      full
      :max-height="120"
      placeholder="Scrolls inside the box beyond 120px"
    ></web-ui-textarea>
  </div>
</template>
```

### Prefix and suffix

Places top-aligned icons or text alongside the first line via the `prefix` and `suffix` slots.

```tsx
import { lucideFileText } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col gap-3">
      <web-ui-textarea aria-label="Notes" clearable placeholder="With a prefix icon">
        <web-ui-icon slot="prefix" icon={lucideFileText}></web-ui-icon>
      </web-ui-textarea>
      <web-ui-textarea aria-label="Feedback" clearable placeholder="Both prefix and suffix are text">
        <span slot="prefix">Notes: </span>
        <span slot="suffix">up to 200 characters</span>
      </web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <web-ui-textarea aria-label="Notes" clearable placeholder="With a prefix icon">
      <web-ui-icon slot="prefix" :icon="lucideFileText"></web-ui-icon>
    </web-ui-textarea>
    <web-ui-textarea aria-label="Feedback" clearable placeholder="Both prefix and suffix are text">
      <span slot="prefix">Notes: </span>
      <span slot="suffix">up to 200 characters</span>
    </web-ui-textarea>
  </div>
</template>

<script setup lang="ts">
import { lucideFileText } from '@greypan/web-ui/icons'
</script>
```

### Controlled value and character count

Syncs `value` on `input`, enforces `maxlength`, and computes a character counter in page state.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [value, setValue] = useState('')
  const [committed, setCommitted] = useState('')

  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-textarea
        full
        clearable
        rows={4}
        maxlength={20}
        value={value}
        placeholder="Up to 20 characters, commits on blur after typing"
        onInput={event => setValue(event.currentTarget.value)}
        onChange={event => setCommitted(event.currentTarget.value)}
      ></web-ui-textarea>
      <div className="flex items-center gap-3 text-sm text-(--wui-color-text-secondary)">
        <output>
          input: {value.length} / 20 · change: {committed ? `${committed.length} chars` : '(not committed)'}
        </output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-textarea
      full
      clearable
      :rows="4"
      :maxlength="20"
      :value="value"
      placeholder="Up to 20 characters, commits on blur after typing"
      @input="value = $event.currentTarget.value"
      @change="committed = $event.currentTarget.value"
    ></web-ui-textarea>
    <div class="flex items-center gap-3 text-sm text-(--wui-color-text-secondary)">
      <output
        >input: {{ value.length }} / 20 · change:
        {{ committed ? `${committed.length} chars` : '(not committed)' }}</output
      >
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const value = ref('')
const committed = ref('')
</script>
```

### Clear button

Shows a first-line-aligned clear button via `clearable` and stretches width to 100% with `full`.

```tsx
export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-textarea
        full
        clearable
        aria-label="Clearable multiline text"
        value="This block can be cleared in one go"
      ></web-ui-textarea>
      <web-ui-textarea full clearable placeholder="No clear button when the value is empty"></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-textarea
      full
      clearable
      aria-label="Clearable multiline text"
      value="This block can be cleared in one go"
    ></web-ui-textarea>
    <web-ui-textarea full clearable placeholder="No clear button when the value is empty"></web-ui-textarea>
  </div>
</template>
```

### Disabled and readonly

Compares `disabled` (non-editable while still resizable via the corner handle) with `readonly` (selectable, copyable, and resizable without editing).

```tsx
export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-textarea
        full
        disabled
        aria-label="Disabled multiline text"
        value="Disabled: readable, not editable"
      ></web-ui-textarea>
      <web-ui-textarea
        full
        readonly
        clearable
        aria-label="Readonly multiline text"
        value="Readonly: the clear button is hidden"
      ></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-textarea
      full
      disabled
      aria-label="Disabled multiline text"
      value="Disabled: readable, not editable"
    ></web-ui-textarea>
    <web-ui-textarea
      full
      readonly
      clearable
      aria-label="Readonly multiline text"
      value="Readonly: the clear button is hidden"
    ></web-ui-textarea>
  </div>
</template>
```

### Variants

Switches the surface style between `glass`, `secondary`, and `ghost` via `variant`.

```tsx
export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-textarea full variant="glass" placeholder="Glass (default)"></web-ui-textarea>
      <web-ui-textarea full variant="secondary" placeholder="Secondary filled"></web-ui-textarea>
      <web-ui-textarea
        full
        variant="ghost"
        aria-label="Ghost multiline text"
        rows={3}
        value="Ghost borderless form; the outer layer owns the container"
      ></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-3">
    <web-ui-textarea full variant="glass" placeholder="Glass (default)"></web-ui-textarea>
    <web-ui-textarea full variant="secondary" placeholder="Secondary filled"></web-ui-textarea>
    <web-ui-textarea
      full
      variant="ghost"
      aria-label="Ghost multiline text"
      :rows="3"
      value="Ghost borderless form; the outer layer owns the container"
    ></web-ui-textarea>
  </div>
</template>
```

### Form value

Submits content under `name` and validates `required` and `minlength` through the host `<form>`.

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
          if (typeof value === 'string') fields.push(`${name}=${value.replace(/\n/g, '\\n')}`)
        }
        setSubmitted(fields.join(' · ') || '(no fields)')
      }}
    >
      <web-ui-textarea
        name="notes"
        rows={3}
        required
        minlength={10}
        placeholder="Notes: required, at least 10 characters"
      ></web-ui-textarea>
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
    <web-ui-textarea
      name="notes"
      :rows="3"
      required
      :minlength="10"
      placeholder="Notes: required, at least 10 characters"
    ></web-ui-textarea>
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
    if (typeof value === 'string') fields.push(`${name}=${value.replace(/\n/g, '\\n')}`)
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

Delegates `focus()`, `blur()`, and `select()` directly to the inner native `<textarea>`.

```tsx
import type { WebUiTextarea } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiTextarea>(null)

  return (
    <div className="flex flex-col gap-3">
      <web-ui-textarea
        aria-label="Multiline text to select"
        ref={fieldRef}
        rows={3}
        value="Type directly to replace after selecting all"
      ></web-ui-textarea>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button onClick={() => fieldRef.current?.focus()}>Focus</web-ui-button>
        <web-ui-button onClick={() => fieldRef.current?.select()}>Select all</web-ui-button>
        <web-ui-button onClick={() => fieldRef.current?.blur()}>Blur</web-ui-button>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <web-ui-textarea
      aria-label="Multiline text to select"
      ref="field"
      :rows="3"
      value="Type directly to replace after selecting all"
    ></web-ui-textarea>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button @click="field?.focus()">Focus</web-ui-button>
      <web-ui-button @click="field?.select()">Select all</web-ui-button>
      <web-ui-button @click="field?.blur()">Blur</web-ui-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiTextarea } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiTextarea>('field')
</script>
```

### CSS variables

Customizes width and clear button color with `--wui-textarea-width` and `--wui-textarea-clear-color`.

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-full flex-wrap items-start gap-3">
      <web-ui-textarea
        clearable
        aria-label="Wider multiline text"
        value="One step wider, clear color set to danger"
        className="max-w-full [--wui-textarea-width:280px] [--wui-textarea-clear-color:var(--wui-color-danger)]"
      ></web-ui-textarea>
      <web-ui-textarea
        clearable
        aria-label="Narrower multiline text"
        value="One step narrower"
        className="[--wui-textarea-width:120px]"
      ></web-ui-textarea>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-full flex-wrap items-start gap-3">
    <web-ui-textarea
      clearable
      aria-label="Wider multiline text"
      value="One step wider, clear color set to danger"
      class="max-w-full [--wui-textarea-width:280px] [--wui-textarea-clear-color:var(--wui-color-danger)]"
    ></web-ui-textarea>
    <web-ui-textarea
      clearable
      aria-label="Narrower multiline text"
      value="One step narrower"
      class="[--wui-textarea-width:120px]"
    ></web-ui-textarea>
  </div>
</template>
```

### Custom size

Scales the clear button and its icon using `--wui-textarea-clear-size`.

```tsx
export default function Demo() {
  return (
    <web-ui-textarea
      clearable
      value="Hello"
      aria-label="Text"
      style={{ '--wui-textarea-clear-size': '24px' }}
    ></web-ui-textarea>
  )
}
```

```vue
<template>
  <web-ui-textarea clearable value="Hello" aria-label="Text" style="--wui-textarea-clear-size: 24px"></web-ui-textarea>
</template>
```

## API

### Props

| Name               | Description                                                                                                                           | Type                                | Default   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | --------- |
| `placeholder`      | Placeholder text.                                                                                                                     | `string`                            | `''`      |
| `name`             | Form field name.                                                                                                                      | `string`                            | `''`      |
| `disabled`         | Disabled state.                                                                                                                       | `boolean`                           | `false`   |
| `readonly`         | Readonly state.                                                                                                                       | `boolean`                           | `false`   |
| `required`         | Required validation.                                                                                                                  | `boolean`                           | `false`   |
| `full`             | Fills the parent's width.                                                                                                             | `boolean`                           | `false`   |
| `clearable`        | Shows the clear button when there is a value and neither `disabled` nor `readonly` is set.                                            | `boolean`                           | `false`   |
| `aria-clear-label` | Accessible name of the clear button; falls back to the built-in English copy (`Clear`).                                               | `string`                            | `''`      |
| `variant`          | Surface variant: `glass`, `secondary` (soft gray fill), or `ghost` (transparent borderless while keeping padding and the focus ring). | `'glass' \| 'secondary' \| 'ghost'` | `'glass'` |
| `rows`             | Number of visible rows; also the starting point for autosize.                                                                         | `number`                            | `3`       |
| `minlength`        | Minimum length validation.                                                                                                            | `number \| undefined`               | -         |
| `maxlength`        | Maximum length validation.                                                                                                            | `number \| undefined`               | -         |
| `autosize`         | Adjusts the height automatically and hides the custom resize handle.                                                                  | `boolean`                           | `false`   |
| `no-resizable`     | Hides the custom bottom-right resize handle and disables manual vertical resizing.                                                    | `boolean`                           | `false`   |
| `max-height`       | Upper bound for the automatic height (px) when `autosize` is enabled; 0 means no limit.                                               | `number`                            | `0`       |
| `aria-label`       | Accessible label.                                                                                                                     | `string \| null`                    | `null`    |
| `aria-labelledby`  | Accessible label reference.                                                                                                           | `string \| undefined`               | -         |
| `value`            | Input value, also the form-submitted value.                                                                                           | `string`                            | `''`      |

### Events

| Name     | Description                                                                              |
| -------- | ---------------------------------------------------------------------------------------- |
| `input`  | Dispatched on every input.                                                               |
| `change` | Forwarded once by the inner native control when the value has changed and focus is lost. |
| `focus`  | The inner native control's `focus`, composed but not bubbling: capture on the host.      |
| `blur`   | The inner native control's `blur`, on the same path as `focus`.                          |

### Slots

| Name     | Description                                                                     |
| -------- | ------------------------------------------------------------------------------- |
| `prefix` | Icon or text to the left of the textarea, aligned with the first line.          |
| `suffix` | Icon or text to the right of the textarea; the clear button is drawn before it. |

### Methods

| Name              | Description                                                                            |
| ----------------- | -------------------------------------------------------------------------------------- |
| `focus(options?)` | Focuses the inner native textarea; no effect when `disabled`.                          |
| `blur()`          | Blurs the inner native textarea.                                                       |
| `select()`        | Selects the current value; no effect when `disabled`, still available when `readonly`. |

### Behavior

The host is not focusable and has no tab stop: both Tab and clicks hand focus to the inner native textarea, and the `focused` attribute tracks the focus state and drives the focus ring.

`input` bubbles and is composed; `change` is re-dispatched by the component as a `composed` event on the host.

The clear button dispatches only `input`, not `change`. This differs from `<web-ui-input>`, so code that only listens to `change` do not receive this clearing.

`autosize` owns the height exclusively and hides the custom resize handle; `no-resizable` also disables manual vertical resizing.

`max-height` applies only when `autosize` is enabled, capping automatic growth so the box scrolls once reached; manual dragging is not capped by `max-height` and clamps its lower bound to the natural height of the current `rows`. `0` means no limit.

The `required` / `minlength` / `maxlength` checks (`valueMissing` / `tooShort` / `tooLong`) are handled by the host `<form>`; `disabled` and form-level disabling also turn validation off.

`readonly` also turns validation off: an empty `required readonly` value does not block submission.

`form.reset()` restores the value from mount time.

`aria-labelledby` is an IDREF that only resolves inside the component, so a reference to an element outside the host yields no name; use `aria-label` to name the control.

An outer `<label for>` cannot connect either, since the host is not a labelable element.

The visible text in the `prefix` slot does not become the control's accessible name.

### Layout

The host is a block box; the width comes from `--wui-textarea-width` (`200px`), and `full` fills the parent. The minimum height comes from `--wui-control-size` (`36px`) and the radius from `calc(var(--wui-control-size) / 2)` (`18px`); `variant="secondary"` uses a soft gray filled background, and `variant="ghost"` removes the border, background, backdrop blur, shadow, and ring.

When neither `autosize` nor `no-resizable` is set, a custom resize handle is anchored to the bottom-right corner of the container (unaffected by `suffix`, and kept visible and draggable in both `disabled` and `readonly` states).

Text takes `--wui-font-size` and line height `--wui-line-height-normal`, at least 16px on coarse-pointer devices so that iOS Safari does not zoom on focus. Placeholder text and slot content take the secondary text color.

The clear button aligns with the first line, staying against it even in a multiline box.

### CSS Custom Properties

| Name                         | Description                                                | Default                          |
| ---------------------------- | ---------------------------------------------------------- | -------------------------------- |
| `--wui-textarea-width`       | Input area width; taken over by `100%` when `full` is set. | `200px`                          |
| `--wui-textarea-clear-color` | Clear button color.                                        | `var(--wui-color-text-tertiary)` |

## FAQ

### Why does clicking the clear button not fire a change event?

Clicking the clear button clears the value and dispatches `input` only, not `change`. Listen to `input` if your state or handler needs to react to clearing.

### How do max-height and autosize work together?

`autosize` automatically fits the height to the content and hides the custom resize handle. `max-height` (in px, `0` for unlimited) applies only when `autosize` is enabled, capping automatic growth so the box scrolls once reached; when `autosize` is off, manual dragging is not capped by `max-height` and cannot shrink below the natural height of the current `rows`.

### How should I label Textarea for accessibility?

Use `aria-label` on `<web-ui-textarea>`. External `<label for>` elements cannot associate with the host, `aria-labelledby` cannot resolve IDs outside the shadow root, and text in the `prefix` slot does not act as the accessible name.

### How does readonly affect validation and the clear button?

When `readonly` is set, the clear button is hidden and constraint validation is turned off (an empty `required readonly` field does not block form submission), while the text remains selectable, copyable, and resizable.
