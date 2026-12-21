# Editable Text

English | [简体中文](./editable-text.CN.md)

An inline plain-text editor that switches into edit mode in place without shifting layout, committing on Enter or blur and cancelling on Escape.

## Samples

### Basic

Click text to edit with the caret at the click position (or Tab to place it at the end), inheriting typography from the surrounding context without layout shift.

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-1.5 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-5 shadow-xs">
      <web-ui-editable-text
        value="Q4 Design System Roadmap"
        aria-label="Document title"
        className="text-lg font-semibold text-(--wui-color-text)"
      ></web-ui-editable-text>
      <web-ui-editable-text
        value="Click either line to edit in place — typography carries smoothly into edit mode"
        aria-label="Document subtitle"
        className="text-sm text-(--wui-color-text-secondary)"
      ></web-ui-editable-text>
    </div>
  )
}
```

```vue
<template>
  <div
    class="flex w-full max-w-md flex-col gap-1.5 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-5 shadow-xs"
  >
    <web-ui-editable-text
      value="Q4 Design System Roadmap"
      aria-label="Document title"
      class="text-lg font-semibold text-(--wui-color-text)"
    ></web-ui-editable-text>
    <web-ui-editable-text
      value="Click either line to edit in place — typography carries smoothly into edit mode"
      aria-label="Document subtitle"
      class="text-sm text-(--wui-color-text-secondary)"
    ></web-ui-editable-text>
  </div>
</template>
```

### Empty value and placeholder

Shows `placeholder` when empty and keeps a clickable line even when both `value` and `placeholder` are empty.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text placeholder="Untitled project" aria-label="Empty"></web-ui-editable-text>
      <web-ui-editable-text
        value="No placeholder when there is a value"
        placeholder="Untitled project"
        aria-label="Has value"
      ></web-ui-editable-text>
      <web-ui-editable-text aria-label="After clearing"></web-ui-editable-text>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text placeholder="Untitled project" aria-label="Empty"></web-ui-editable-text>
    <web-ui-editable-text
      value="No placeholder when there is a value"
      placeholder="Untitled project"
      aria-label="Has value"
    ></web-ui-editable-text>
    <web-ui-editable-text aria-label="After clearing"></web-ui-editable-text>
  </div>
</template>
```

### Multiline

Renders existing `\n` line breaks and wraps long text naturally (`pre-wrap`) without layout shifts when entering edit mode.

```tsx
export default function Demo() {
  return (
    <web-ui-editable-text
      className="w-80 max-w-full"
      value={
        'The first line breaks where the value has a newline\nThe second line of longer copy wraps at the box width; the text state and the edit state share the same box'
      }
      placeholder="Multiline placeholder"
      aria-label="Multiline"
    ></web-ui-editable-text>
  )
}
```

```vue
<template>
  <web-ui-editable-text
    class="w-80 max-w-full"
    :value="multiline"
    placeholder="Multiline placeholder"
    aria-label="Multiline"
  ></web-ui-editable-text>
</template>

<script setup lang="ts">
const multiline =
  'The first line breaks where the value has a newline\nThe second line of longer copy wraps at the box width; the text state and the edit state share the same box'
</script>
```

### Disabled and readonly

`disabled` blocks editing and removes the tab stop without dimming, while `readonly` still allows focusing and copying.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text
        value="Disabled: cannot be clicked and is out of the tab order"
        disabled
        aria-label="Disabled"
      ></web-ui-editable-text>
      <web-ui-editable-text
        placeholder="Disabled and empty: still shows the placeholder"
        disabled
        aria-label="Disabled empty"
      ></web-ui-editable-text>
      <web-ui-editable-text
        value="Readonly: can select and copy, cannot edit"
        readonly
        aria-label="Readonly"
      ></web-ui-editable-text>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text
      value="Disabled: cannot be clicked and is out of the tab order"
      disabled
      aria-label="Disabled"
    ></web-ui-editable-text>
    <web-ui-editable-text
      placeholder="Disabled and empty: still shows the placeholder"
      disabled
      aria-label="Disabled empty"
    ></web-ui-editable-text>
    <web-ui-editable-text
      value="Readonly: can select and copy, cannot edit"
      readonly
      aria-label="Readonly"
    ></web-ui-editable-text>
  </div>
</template>
```

### Focus and select all

Call `focus()` or `select()` to enter edit mode programmatically, with `select()` also highlighting the full value.

```tsx
import type { WebUiEditableText } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiEditableText>(null)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text
        ref={fieldRef}
        value="Type directly to replace after selecting all"
        aria-label="Replace"
      ></web-ui-editable-text>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button onClick={() => fieldRef.current?.focus()}>Focus</web-ui-button>
        <web-ui-button onClick={() => fieldRef.current?.select()}>Select all</web-ui-button>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text
      ref="field"
      value="Type directly to replace after selecting all"
      aria-label="Replace"
    ></web-ui-editable-text>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button @click="field?.focus()">Focus</web-ui-button>
      <web-ui-button @click="field?.select()">Select all</web-ui-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEditableText } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiEditableText>('field')
</script>
```

### CSS variables

Customize whitespace, word-breaking, and caret color using `--wui-editable-text-white-space`, `--wui-editable-text-overflow-wrap`, and `--wui-color-accent`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text
        value="AAAABBBBCCCCDDDDEEEE"
        className="w-32"
        aria-label="Long word breaking"
      ></web-ui-editable-text>
      <web-ui-editable-text
        value={'Whitespace is preserved as-is\npre-wrap by default'}
        className="w-40 [--wui-editable-text-white-space:pre]"
        aria-label="Preserve whitespace"
      ></web-ui-editable-text>
      <web-ui-editable-text
        value="Caret color changed to this accent"
        className="[--wui-color-accent:#7c3aed]"
      ></web-ui-editable-text>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text
      value="AAAABBBBCCCCDDDDEEEE"
      class="w-32"
      aria-label="Long word breaking"
    ></web-ui-editable-text>
    <web-ui-editable-text
      :value="spacing"
      class="w-40 [--wui-editable-text-white-space:pre]"
      aria-label="Preserve whitespace"
    ></web-ui-editable-text>
    <web-ui-editable-text
      value="Caret color changed to this accent"
      class="[--wui-color-accent:#7c3aed]"
    ></web-ui-editable-text>
  </div>
</template>

<script setup lang="ts">
const spacing = 'Whitespace is preserved as-is\npre-wrap by default'
</script>
```

### Controlled value and commit

Listen to `input` for live drafts and `change` for committed values on Enter or blur.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [title, setTitle] = useState('Quarterly review')
  const [draft, setDraft] = useState('')
  const [committed, setCommitted] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text
        value={title}
        aria-label="Title"
        placeholder="Untitled"
        onInput={event => setDraft(event.currentTarget.value)}
        onChange={event => {
          setTitle(event.currentTarget.value)
          setCommitted(event.currentTarget.value)
        }}
      ></web-ui-editable-text>
      <output className="text-sm text-(--wui-color-text-secondary)">
        input draft: {draft || '(nothing typed yet)'} · change commit: {committed || '(not committed)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text
      :value="title"
      aria-label="Title"
      placeholder="Untitled"
      @input="onInput"
      @change="onChange"
    ></web-ui-editable-text>
    <output class="text-sm text-(--wui-color-text-secondary)">
      input draft: {{ draft || '(nothing typed yet)' }} · change commit: {{ committed || '(not committed)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const title = ref('Quarterly review')
const draft = ref('')
const committed = ref('')

function onInput(event: WebUiEvent<WebUiEditableText, 'input'>) {
  draft.value = event.currentTarget.value
}

function onChange(event: WebUiEvent<WebUiEditableText, 'change'>) {
  const value = event.currentTarget.value
  title.value = value
  committed.value = value
}
</script>
```

### Escape cancels

Pressing Escape restores the pre-edit value, returns focus to the host, and dispatches a non-bubbling `cancel` event.

```tsx
import type { WebUiEditableText } from '@greypan/web-ui'
import { useEffect, useRef, useState } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiEditableText>(null)
  const [last, setLast] = useState('No action yet')

  useEffect(() => {
    const element = fieldRef.current
    if (!element) return
    const onCancel = () => setLast('cancel: Escape restored the value to the state when editing began')
    element.addEventListener('cancel', onCancel)
    return () => element.removeEventListener('cancel', onCancel)
  }, [])

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-editable-text ref={fieldRef} value="Change a few characters, then press Escape"></web-ui-editable-text>
      <output className="text-sm text-(--wui-color-text-secondary)">{last}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text value="Change a few characters, then press Escape" @cancel="onCancel"></web-ui-editable-text>
    <output class="text-sm text-(--wui-color-text-secondary)">{{ last }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const last = ref('No action yet')

function onCancel() {
  last.value = 'cancel: Escape restored the value to the state when editing began'
}
</script>
```

### Form value

Participates in native `<form>` submission via `name` and restores its mount-time value on `form.reset()`.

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
          if (typeof value === 'string') fields.push(`${name}=${value.replace(/\n/g, '\\n') || '(empty)'}`)
        }
        setSubmitted(fields.join(' · ') || '(no fields)')
      }}
    >
      <div className="flex flex-col items-start gap-1">
        <span className="text-sm text-(--wui-color-text-secondary)">Title</span>
        <web-ui-editable-text name="title" value="Initial title" aria-label="Title"></web-ui-editable-text>
      </div>
      <div className="flex flex-col items-start gap-1">
        <span className="text-sm text-(--wui-color-text-secondary)">Summary: optional</span>
        <web-ui-editable-text
          name="bio"
          className="w-80 max-w-full"
          placeholder="Write a one-line summary"
          aria-label="Summary"
        ></web-ui-editable-text>
      </div>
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
    <div class="flex flex-col items-start gap-1">
      <span class="text-sm text-(--wui-color-text-secondary)">Title</span>
      <web-ui-editable-text name="title" value="Initial title" aria-label="Title"></web-ui-editable-text>
    </div>
    <div class="flex flex-col items-start gap-1">
      <span class="text-sm text-(--wui-color-text-secondary)">Summary: optional</span>
      <web-ui-editable-text
        name="bio"
        class="w-80 max-w-full"
        placeholder="Write a one-line summary"
        aria-label="Summary"
      ></web-ui-editable-text>
    </div>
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
    if (typeof value === 'string') fields.push(`${name}=${value.replace(/\n/g, '\\n') || '(empty)'}`)
  }
  submitted.value = fields.join(' · ') || '(no fields)'
}

function reset() {
  form.value?.reset()
  submitted.value = ''
}
</script>
```

### Preserving the draft on unmount

Enable `commit-on-unmount` to commit unsaved edits as a `change` event when the element is removed mid-edit.

```tsx
import type { WebUiEditableText } from '@greypan/web-ui'
import { useEffect, useRef, useState } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiEditableText>(null)
  const [mounted, setMounted] = useState(true)
  const [saved, setSaved] = useState('')

  // The unmount is driven by this render, so change never reaches React's delegated root: attach a native listener and read the value from the element
  useEffect(() => {
    const element = fieldRef.current
    if (!element) return
    const onChange = () => {
      const value = element.value
      queueMicrotask(() => setSaved(value))
    }
    element.addEventListener('change', onChange)
    return () => element.removeEventListener('change', onChange)
  }, [mounted])

  return (
    <div className="flex flex-col items-start gap-3">
      {mounted ? (
        <web-ui-editable-text
          ref={fieldRef}
          commit-on-unmount
          value="Change a few characters, then click the unmount button below"
          aria-label="Unmountable"
        ></web-ui-editable-text>
      ) : (
        <span className="text-sm text-(--wui-color-text-secondary)">This line has been removed from the DOM</span>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button onClick={() => setMounted(false)}>Unmount this line</web-ui-button>
        <web-ui-button onClick={() => setMounted(true)}>Mount again</web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">
          Preserved on unmount: {saved || '(nothing yet)'}
        </output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-editable-text
      v-if="mounted"
      commit-on-unmount
      value="Change a few characters, then click the unmount button below"
      aria-label="Unmountable"
      @change="saveDraft"
    ></web-ui-editable-text>
    <span v-else class="text-sm text-(--wui-color-text-secondary)">This line has been removed from the DOM</span>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button @click="mounted = false">Unmount this line</web-ui-button>
      <web-ui-button @click="mounted = true">Mount again</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)"
        >Preserved on unmount: {{ saved || '(nothing yet)' }}</output
      >
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const mounted = ref(true)
const saved = ref('')

// The unmount is driven by this render: when change arrives the element is leaving the document, so take the value out first and then hand it to state
function saveDraft(event: WebUiEvent<WebUiEditableText, 'change'>) {
  const value = event.currentTarget.value
  queueMicrotask(() => (saved.value = value))
}
</script>
```

## API

### Props

| Name                | Description                                                                                                        | Type             | Default |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------- | ------- |
| `name`              | Form field name.                                                                                                   | `string`         | `''`    |
| `placeholder`       | Placeholder text shown when the value is empty.                                                                    | `string`         | `''`    |
| `disabled`          | Disabled state; affects behavior only, without visual dimming.                                                     | `boolean`        | `false` |
| `readonly`          | Readonly state: can still be focused and selected, but cannot be edited or committed.                              | `boolean`        | `false` |
| `commit-on-unmount` | Ends edit mode with commit semantics on unmount; under WebKit there is no blur, and only this preserves the draft. | `boolean`        | `false` |
| `aria-label`        | Accessible name.                                                                                                   | `string \| null` | `null`  |
| `value`             | Current value, also the form-submitted value.                                                                      | `string`         | `''`    |

### Events

| Name     | Description                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------- |
| `input`  | Fires on every input.                                                                                   |
| `change` | Fires when the draft is committed (Enter or blur); exactly one per commit.                              |
| `cancel` | Fires when Escape cancels; does not bubble or compose: listeners always attach to the component itself. |

### Methods

| Name       | Description                                                                                                                                                                                                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `focus()`  | Focuses the host and enters edit mode with the caret at the end of the text; when `disabled` the host has no tab stop and calling it has no effect.                                                                                                                                |
| `blur()`   | While editing it is equivalent to a blur commit: the draft becomes the new value and exactly one `change` is dispatched (under `readonly` it only exits editing without dispatching). Outside edit mode it is a no-op; moving focus outside the component is the same commit path. |
| `select()` | Enters edit mode and selects the content; when already in edit mode it only selects again. Does not enter edit mode when `disabled`.                                                                                                                                               |

### CSS Custom Properties

| Name                                | Description                                                                                                           | Default                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `--wui-editable-text-white-space`   | Whitespace handling shared by the display state and the edit state                                                    | `pre-wrap`                |
| `--wui-editable-text-overflow-wrap` | Word-break handling shared by both; by default long runs without spaces break inside the box, matching native editing | `anywhere`                |
| `--wui-color-caret`                 | Text caret color in edit mode                                                                                         | `var(--wui-color-accent)` |

## FAQ

### How do Enter, blur, and Escape behave during editing?

Both `Enter` and `blur` commit the draft and dispatch one `change` event: `Enter` does not insert a newline and returns focus to the host (showing the keyboard focus ring), while `blur` leaves focus wherever the user moved it. Only `Escape` cancels—restoring the initial value, returning focus to the host, dispatching `cancel` instead of `change`, and consuming the key press so an enclosing drawer or menu does not close.

### Why is my cancel listener not firing in React?

`cancel` neither bubbles nor crosses shadow boundaries (`composed: false`), and React has no synthetic `onCancel` for it. Attach a native `addEventListener('cancel', ...)` directly on the `<web-ui-editable-text>` ref.

### When should I enable commit-on-unmount, and how should I read the value?

Enable `commit-on-unmount` if an editable row can be unmounted mid-edit (for example in virtual lists or tabs), because WebKit discards the draft without firing `blur` on removal. When enabled, unmounting commits a modified draft and dispatches one `change` event (not under `disabled` or `readonly`). Because framework-driven unmounts prevent `change` from reaching delegated event roots, attach a native `change` listener and copy `element.value` into external state (e.g. via `queueMicrotask`). Hiding an ancestor with `display: none` is not an unmount—call `blur()` explicitly in that case.

### Does editable-text support form validation or custom line-height?

`<web-ui-editable-text>` submits its current value (including an empty string) via `name`, but has no `required` prop or built-in constraint validation—handle validation externally. For layout, keep `line-height` at least `1` so text does not shift when entering edit mode; edit mode is reflected via the `editing` attribute on the host. On coarse-pointer devices (`@media (pointer: coarse)`), both display and edit layers enforce `font-size: max(16px, 1em)` so iOS Safari does not auto-zoom on focus while keeping both states pixel-identical.
