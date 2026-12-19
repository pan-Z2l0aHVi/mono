# Autocomplete

English | [简体中文](./autocomplete.CN.md)

A single-value combobox that filters `web-ui-option` candidates as you type and exposes the matched option's value as `selected-value`.

## Samples

### Basic

Bind input text with `value`, filter candidates by label, and read `selected-value` on `change`.

```tsx
import { useState } from 'react'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']

export default function Demo() {
  const [text, setText] = useState('')
  const [picked, setPicked] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-autocomplete
        aria-label="Frontend framework"
        value={text}
        placeholder="Type a framework name"
        onInput={event => setText(event.currentTarget.value)}
        onChange={event => {
          setText(event.currentTarget.value)
          setPicked(event.currentTarget.selectedValue)
        }}
      >
        {frameworks.map(name => (
          <web-ui-option key={name} value={name} label={name}></web-ui-option>
        ))}
      </web-ui-autocomplete>
      <output className="text-sm text-(--wui-color-text-secondary)">
        input: {text || '(empty)'} · selected-value: {picked || '(empty)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-autocomplete
      aria-label="Frontend framework"
      :value="text"
      placeholder="Type a framework name"
      @input="onInput"
      @change="onChange"
    >
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
    <output class="text-sm text-(--wui-color-text-secondary)">
      input: {{ text || '(empty)' }} · selected-value: {{ picked || '(empty)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']
const text = ref('')
const picked = ref('')

function onInput(event: WebUiEvent<WebUiAutocomplete, 'input'>) {
  text.value = event.currentTarget.value
}

function onChange(event: WebUiEvent<WebUiAutocomplete, 'change'>) {
  text.value = event.currentTarget.value
  picked.value = event.currentTarget.selectedValue
}
</script>
```

### Filter modes

Switch `filter` between `contains` (default), `prefix`, and `none` to control how candidates are matched.

```tsx
import { useState } from 'react'

type FilterMode = 'contains' | 'prefix' | 'none'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']

export default function Demo() {
  const [mode, setMode] = useState<FilterMode>('contains')

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-select
          className="[--wui-input-width:140px]"
          aria-label="Filter mode"
          value={mode}
          onChange={event => setMode(event.currentTarget.value as FilterMode)}
        >
          <web-ui-option value="contains" label="contains"></web-ui-option>
          <web-ui-option value="prefix" label="prefix"></web-ui-option>
          <web-ui-option value="none" label="none"></web-ui-option>
        </web-ui-select>
        <output className="text-sm text-(--wui-color-text-secondary)">Current mode: {mode}</output>
      </div>
      <web-ui-autocomplete aria-label="Filter mode demo" filter={mode} placeholder="Type a framework name">
        {frameworks.map(name => (
          <web-ui-option key={name} value={name} label={name}></web-ui-option>
        ))}
      </web-ui-autocomplete>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-select class="[--wui-input-width:140px]" aria-label="Filter mode" :value="mode" @change="onModeChange">
        <web-ui-option value="contains" label="contains"></web-ui-option>
        <web-ui-option value="prefix" label="prefix"></web-ui-option>
        <web-ui-option value="none" label="none"></web-ui-option>
      </web-ui-select>
      <output class="text-sm text-(--wui-color-text-secondary)">Current mode: {{ mode }}</output>
    </div>
    <web-ui-autocomplete aria-label="Filter mode demo" :filter="mode" placeholder="Type a framework name">
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEvent, WebUiSelect } from '@greypan/web-ui'
import { ref } from 'vue'

type FilterMode = 'contains' | 'prefix' | 'none'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']
const mode = ref<FilterMode>('contains')

function onModeChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  mode.value = event.currentTarget.value as FilterMode
}
</script>
```

### change and selected-value

Compare live `input` updates with the committed `selected-value` reported in `change`.

```tsx
import { useState } from 'react'

const cities = [
  { label: 'Beijing', value: 'beijing' },
  { label: 'Shanghai', value: 'shanghai' },
  { label: 'Guangzhou', value: 'guangzhou' },
  { label: 'Shenzhen', value: 'shenzhen' }
]

export default function Demo() {
  const [text, setText] = useState('')
  const [liveSelected, setLiveSelected] = useState('')
  const [committed, setCommitted] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-autocomplete
        aria-label="City selection"
        placeholder="Select Beijing, then delete one character"
        onInput={event => {
          const host = event.currentTarget
          setText(host.value)
          // selected-value is derived during the component's update cycle; only the next frame reads the value matching the current text
          requestAnimationFrame(() => setLiveSelected(host.selectedValue))
        }}
        onChange={event => {
          setText(event.currentTarget.value)
          setLiveSelected(event.currentTarget.selectedValue)
          setCommitted(event.currentTarget.selectedValue)
        }}
      >
        {cities.map(city => (
          <web-ui-option key={city.value} value={city.value} label={city.label}></web-ui-option>
        ))}
      </web-ui-autocomplete>
      <output className="text-sm text-(--wui-color-text-secondary)">
        input: {text || '(empty)'} · selected-value: {liveSelected || '(empty)'}
      </output>
      <output className="text-sm text-(--wui-color-text-secondary)">
        selected-value of the latest change: {committed || '(empty)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-autocomplete
      aria-label="City selection"
      placeholder="Select Beijing, then delete one character"
      @input="onInput"
      @change="onChange"
    >
      <web-ui-option v-for="city in cities" :key="city.value" :value="city.value" :label="city.label"></web-ui-option>
    </web-ui-autocomplete>
    <output class="text-sm text-(--wui-color-text-secondary)">
      input: {{ text || '(empty)' }} · selected-value: {{ liveSelected || '(empty)' }}
    </output>
    <output class="text-sm text-(--wui-color-text-secondary)">
      selected-value of the latest change: {{ committed || '(empty)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const cities = [
  { label: 'Beijing', value: 'beijing' },
  { label: 'Shanghai', value: 'shanghai' },
  { label: 'Guangzhou', value: 'guangzhou' },
  { label: 'Shenzhen', value: 'shenzhen' }
]
const text = ref('')
const liveSelected = ref('')
const committed = ref('')

function onInput(event: WebUiEvent<WebUiAutocomplete, 'input'>) {
  const host = event.currentTarget
  text.value = host.value
  // selected-value is derived during the component's update cycle; only the next frame reads the value matching the current text
  requestAnimationFrame(() => (liveSelected.value = host.selectedValue))
}

function onChange(event: WebUiEvent<WebUiAutocomplete, 'change'>) {
  text.value = event.currentTarget.value
  liveSelected.value = event.currentTarget.selectedValue
  committed.value = event.currentTarget.selectedValue
}
</script>
```

### Trigger modes

Disable automatic opening with `trigger="none"` and control the panel programmatically using `show()` and `hide()`.

```tsx
import type { WebUiAutocomplete } from '@greypan/web-ui'
import { useRef, useState } from 'react'

export default function Demo() {
  const field = useRef<WebUiAutocomplete>(null)
  const [last, setLast] = useState('—')

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <web-ui-autocomplete
        ref={field}
        trigger="none"
        placeholder="none mode"
        aria-label="none mode"
        onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}
      >
        <web-ui-option value="bug" label="Bug"></web-ui-option>
        <web-ui-option value="feature" label="Feature"></web-ui-option>
      </web-ui-autocomplete>
      <div className="flex flex-wrap items-center gap-2">
        <web-ui-button size="28" variant="secondary" onClick={() => field.current?.show()}>
          show()
        </web-ui-button>
        <web-ui-button size="28" variant="secondary" onClick={() => field.current?.hide()}>
          hide()
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">Last detail.open = {last}</output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <web-ui-autocomplete
      ref="field"
      trigger="none"
      placeholder="none mode"
      aria-label="none mode"
      @open-change="last = $event.detail.open ? 'true' : 'false'"
    >
      <web-ui-option value="bug" label="Bug"></web-ui-option>
      <web-ui-option value="feature" label="Feature"></web-ui-option>
    </web-ui-autocomplete>
    <div class="flex flex-wrap items-center gap-2">
      <web-ui-button size="28" variant="secondary" @click="field?.show()">show()</web-ui-button>
      <web-ui-button size="28" variant="secondary" @click="field?.hide()">hide()</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">Last detail.open = {{ last }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete } from '@greypan/web-ui'
import { ref, useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiAutocomplete>('field')
const last = ref('—')
</script>
```

### Custom trigger slot

Replace the default input with a multiline `web-ui-textarea` in the `trigger` slot.

```tsx
import type { WebUiAutocomplete } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiAutocomplete>(null)

  return (
    <div className="flex w-full max-w-full flex-col items-start gap-3">
      <web-ui-autocomplete
        ref={fieldRef}
        className="max-w-full"
        aria-label="Multiline autocomplete"
        filter="none"
        trigger="click focus"
      >
        <web-ui-textarea
          slot="trigger"
          rows={3}
          className="max-w-full [--wui-textarea-width:320px]"
          aria-label="Multiline autocomplete input"
          placeholder="Multiline trigger: Enter inserts a newline, Escape or blur (with `focus` enabled) closes the panel"
        ></web-ui-textarea>
        <web-ui-option value="bug" label="Bug"></web-ui-option>
        <web-ui-option value="feature" label="Feature"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-button onClick={() => fieldRef.current?.focus()}>Focus the trigger</web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-full flex-col items-start gap-3">
    <web-ui-autocomplete
      ref="field"
      class="max-w-full"
      aria-label="Multiline autocomplete"
      filter="none"
      trigger="click focus"
    >
      <web-ui-textarea
        slot="trigger"
        :rows="3"
        class="max-w-full [--wui-textarea-width:320px]"
        aria-label="Multiline autocomplete input"
        placeholder="Multiline trigger: Enter inserts a newline, Escape or blur (with `focus` enabled) closes the panel"
      ></web-ui-textarea>
      <web-ui-option value="bug" label="Bug"></web-ui-option>
      <web-ui-option value="feature" label="Feature"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-button @click="field?.focus()">Focus the trigger</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiAutocomplete>('field')
</script>
```

### Allow custom values

Enable `allow-custom-value` so pressing Enter submits text outside the candidate list.

```tsx
import { useState } from 'react'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']

export default function Demo() {
  const [submitted, setSubmitted] = useState('')
  const [selected, setSelected] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-autocomplete
        aria-label="Custom value input"
        allowCustomValue
        placeholder="Type text outside the candidates, then press Enter"
        onChange={event => {
          setSubmitted(event.currentTarget.value)
          setSelected(event.currentTarget.selectedValue)
        }}
      >
        {frameworks.map(name => (
          <web-ui-option key={name} value={name} label={name}></web-ui-option>
        ))}
      </web-ui-autocomplete>
      <output className="text-sm text-(--wui-color-text-secondary)">
        Last submitted: {submitted || '(empty)'} · selected-value: {selected || '(empty)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-autocomplete
      aria-label="Custom value input"
      allow-custom-value
      placeholder="Type text outside the candidates, then press Enter"
      @change="onChange"
    >
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
    <output class="text-sm text-(--wui-color-text-secondary)">
      Last submitted: {{ submitted || '(empty)' }} · selected-value: {{ selected || '(empty)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete, WebUiEvent } from '@greypan/web-ui'
import { ref } from 'vue'

const frameworks = ['Vue', 'React', 'Svelte', 'Angular']
const submitted = ref('')
const selected = ref('')

function onChange(event: WebUiEvent<WebUiAutocomplete, 'change'>) {
  submitted.value = event.currentTarget.value
  selected.value = event.currentTarget.selectedValue
}
</script>
```

### Disabled and readonly

Both `disabled` and `readonly` display the current `value` while blocking editing and dropdown opening.

```tsx
const frameworks = ['Vue', 'React', 'Svelte', 'Angular']

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-autocomplete aria-label="Disabled example" value="Vue" disabled placeholder="Disabled">
        {frameworks.map(name => (
          <web-ui-option key={name} value={name} label={name}></web-ui-option>
        ))}
      </web-ui-autocomplete>
      <web-ui-autocomplete aria-label="Readonly example" value="Vue" readonly placeholder="Readonly">
        {frameworks.map(name => (
          <web-ui-option key={name} value={name} label={name}></web-ui-option>
        ))}
      </web-ui-autocomplete>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-autocomplete aria-label="Disabled example" value="Vue" disabled placeholder="Disabled">
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-autocomplete aria-label="Readonly example" value="Vue" readonly placeholder="Readonly">
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
  </div>
</template>

<script setup lang="ts">
const frameworks = ['Vue', 'React', 'Svelte', 'Angular']
</script>
```

### Input configuration

Configure the default trigger with `clearable`, `autocomplete`, and the `prefix` / `suffix` slots.

```tsx
export default function Demo() {
  return (
    <web-ui-autocomplete aria-label="Search frameworks" clearable autocomplete="off" placeholder="Search">
      <span slot="prefix">🔍</span>
      <span slot="suffix">⌘K</span>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-autocomplete>
  )
}
```

```vue
<template>
  <web-ui-autocomplete aria-label="Search frameworks" clearable autocomplete="off" placeholder="Search">
    <span slot="prefix">🔍</span>
    <span slot="suffix">⌘K</span>
    <web-ui-option value="react" label="React"></web-ui-option>
    <web-ui-option value="vue" label="Vue"></web-ui-option>
  </web-ui-autocomplete>
</template>
```

### Variants

Switch the default input surface between `glass` (default), `secondary`, and `ghost`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-autocomplete aria-label="Glass variant" variant="glass" placeholder="Glass (default)">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete aria-label="Secondary variant" variant="secondary" placeholder="Secondary">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete aria-label="Ghost variant" variant="ghost" placeholder="Ghost">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-autocomplete aria-label="Glass variant" variant="glass" placeholder="Glass (default)">
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-autocomplete aria-label="Secondary variant" variant="secondary" placeholder="Secondary">
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-autocomplete aria-label="Ghost variant" variant="ghost" placeholder="Ghost">
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-autocomplete>
  </div>
</template>
```

### Scrollable long list

Lists taller than the default `280px` max height scroll vertically inside the dropdown panel.

```tsx
const languages = [
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'rust', label: 'Rust' },
  { value: 'go', label: 'Go' },
  { value: 'java', label: 'Java' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'swift', label: 'Swift' },
  { value: 'csharp', label: 'C#' },
  { value: 'cpp', label: 'C++' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'elixir', label: 'Elixir' },
  { value: 'zig', label: 'Zig' },
  { value: 'ocaml', label: 'OCaml' }
]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-autocomplete aria-label="Few suggestions" placeholder="Short list (no scrollbar)">
        <web-ui-option value="typescript" label="TypeScript"></web-ui-option>
        <web-ui-option value="rust" label="Rust"></web-ui-option>
        <web-ui-option value="go" label="Go"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete aria-label="Long language list" placeholder="Search language (scrolls past 280px)">
        {languages.map(lang => (
          <web-ui-option key={lang.value} value={lang.value} label={lang.label}></web-ui-option>
        ))}
      </web-ui-autocomplete>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-autocomplete aria-label="Few suggestions" placeholder="Short list (no scrollbar)">
      <web-ui-option value="typescript" label="TypeScript"></web-ui-option>
      <web-ui-option value="rust" label="Rust"></web-ui-option>
      <web-ui-option value="go" label="Go"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-autocomplete aria-label="Long language list" placeholder="Search language (scrolls past 280px)">
      <web-ui-option
        v-for="lang in languages"
        :key="lang.value"
        :value="lang.value"
        :label="lang.label"
      ></web-ui-option>
    </web-ui-autocomplete>
  </div>
</template>

<script setup lang="ts">
const languages = [
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'rust', label: 'Rust' },
  { value: 'go', label: 'Go' },
  { value: 'java', label: 'Java' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'swift', label: 'Swift' },
  { value: 'csharp', label: 'C#' },
  { value: 'cpp', label: 'C++' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'elixir', label: 'Elixir' },
  { value: 'zig', label: 'Zig' },
  { value: 'ocaml', label: 'OCaml' }
]
</script>
```

## API

### Props

| Name                 | Description                                                                                                                                                    | Type                                | Default      |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ------------ |
| `placeholder`        | Input placeholder text.                                                                                                                                        | `string`                            | `''`         |
| `type`               | Default input type.                                                                                                                                            | `string`                            | `'text'`     |
| `autocomplete`       | Browser autofill hint for the default input.                                                                                                                   | `string`                            | `''`         |
| `clearable`          | Shows a clear button.                                                                                                                                          | `boolean`                           | `false`      |
| `full`               | Makes the default input fill the available width.                                                                                                              | `boolean`                           | `false`      |
| `aria-clear-label`   | Accessible name for the clear button.                                                                                                                          | `string`                            | `''`         |
| `variant`            | Surface variant for the default input: `glass`, `secondary` (soft gray fill), or `ghost` (transparent borderless); ignored when using a custom `trigger` slot. | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`    |
| `disabled`           | Disabled state: no input, no dropdown.                                                                                                                         | `boolean`                           | `false`      |
| `readonly`           | Readonly state: no input, no dropdown.                                                                                                                         | `boolean`                           | `false`      |
| `required`           | Required validation.                                                                                                                                           | `boolean`                           | `false`      |
| `portal`             | Renders the dropdown panel in the theme overlay container.                                                                                                     | `boolean`                           | `false`      |
| `placement`          | Placement of the dropdown panel; defaults to expanding downward, centered on the trigger.                                                                      | `Placement`                         | `'bottom'`   |
| `no-scroll-lock`     | Does not lock page scrolling while open.                                                                                                                       | `boolean`                           | `false`      |
| `allow-custom-value` | Allows Enter to submit input text that is not among the candidates.                                                                                            | `boolean`                           | `false`      |
| `overlayContainer`   | Explicit portal container (property, not attribute).                                                                                                           | `OverlayContainer`                  | —            |
| `name`               | Form field name.                                                                                                                                               | `string`                            | `''`         |
| `aria-label`         | Accessible name.                                                                                                                                               | `string \| null`                    | `null`       |
| `aria-labelledby`    | Accessible name reference.                                                                                                                                     | `string \| undefined`               | —            |
| `filter`             | Candidate filtering mode: `contains` (default), `prefix`, or `none`.                                                                                           | `FilterMode`                        | `'contains'` |
| `value`              | Current input text, also the form-submitted value.                                                                                                             | `string`                            | `''`         |
| `trigger`            | Trigger gesture set, separated by spaces or commas: `click`, `hover`, `focus`, `none`; reads back as a comma-separated canonical string.                       | `string`                            | `'click'`    |
| `show-delay`         | Hover-open delay (milliseconds); only hover-originated opens use it.                                                                                           | `number`                            | `200`        |
| `hide-delay`         | Hover-close delay (milliseconds); only hover-originated closes use it.                                                                                         | `number`                            | `100`        |
| `open`               | Declarative switch; writing it directly is silent and does not dispatch `open-change`.                                                                         | `boolean`                           | `false`      |
| `isOpen`             | Whether the panel is currently open (read-only).                                                                                                               | `boolean`                           | —            |

### Events

| Name          | Description                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `input`       | Fires on input; `value` is the current text.                                                                                                 |
| `change`      | Fires when a candidate is selected, a custom value is submitted, or the input is cleared.                                                    |
| `focus`       | Fires when the trigger gains focus.                                                                                                          |
| `blur`        | Fires when the trigger loses focus.                                                                                                          |
| `open-change` | Dispatched when gestures or `show()` / `hide()` change the open state; `detail.open` is the current state. Writing `open` does not dispatch. |

### Slots

| Name      | Description                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------ |
| `trigger` | Custom content for the trigger area, replacing the default input.                                                  |
| `prefix`  | Content before the default input.                                                                                  |
| `suffix`  | Content after the default input.                                                                                   |
| `default` | Projects `<web-ui-option>` candidates; other nodes also count as panel content and can carry a custom empty state. |

### Methods

| Name       | Description                                                                                                                                                                                                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `focus()`  | Focuses the current trigger: a `web-ui-input` / `web-ui-textarea` trigger hands focus to its inner native control, while a custom trigger without its own focus redirection gets focus on the trigger element itself. |
| `blur()`   | Blurs the current trigger.                                                                                                                                                                                            |
| `show()`   | Opens the panel and dispatches `open-change`; available under `none` as well.                                                                                                                                         |
| `hide()`   | Closes the panel and dispatches `open-change`; no effect when already closed.                                                                                                                                         |
| `toggle()` | Toggles according to the current `open` and dispatches `open-change`.                                                                                                                                                 |

### CSS Custom Properties

| Name                            | Description                                | Default                   |
| ------------------------------- | ------------------------------------------ | ------------------------- |
| `--wui-autocomplete-max-width`  | Dropdown maximum width                     | `500px`                   |
| `--wui-autocomplete-max-height` | Maximum height of the dropdown scroll area | `280px`                   |
| `--wui-overlay-min-width`       | Dropdown minimum width                     | `200px`                   |
| `--wui-color-caret`             | Input text caret color                     | `var(--wui-color-accent)` |

## FAQ

### How do value and selected-value differ during input and change?

`value` is the current input text (and the value submitted in a form), while `selected-value` holds the matched option's value and clears whenever the text no longer exactly matches an enabled option's label. Because `selected-value` updates during the component's update cycle, reading it inside an `input` handler requires waiting one frame (`requestAnimationFrame`); in `change`, `selected-value` already reflects the committed selection. Clicking the clear button (`clearable`) dispatches `input` followed by `change`.

### When does the dropdown panel open or stay closed?

Automatic gestures (click, typing, arrow keys, focus, and hover) only open the panel when there is visible content to show: either a matching candidate or any other element in the `default` slot (such as a custom empty state; filtered or `hidden` options, comments, whitespace-only text, and `script` / `style` / `template` nodes do not count). If the last visible content disappears while the panel is open, it collapses immediately. `show()` and writing `open` can still open an empty panel, and adding content while closed does not auto-open it.

### How do trigger modes and hover delays work?

`trigger` accepts space- or comma-separated `click`, `hover`, `focus`, or `none` (default `click`). Clicking the input opens the panel without toggling it closed; closing happens on outside click (for `click`), focus loss (for `focus`), Escape (except under `none`), selecting an option, or calling `hide()`. `none` disables all automatic opening—including typing and ArrowDown—and takes precedence with a development warning if combined with other gestures. `show-delay` and `hide-delay` apply only to `hover` opens and closes; other triggers act immediately.

### How do I use a custom trigger slot and what changes for multiline inputs?

Put any focusable editable element that exposes a string `value` property and dispatches `input`, `click`, `focus`, and `blur` (such as `web-ui-input` or `web-ui-textarea`) into `slot="trigger"`:

```html
<web-ui-autocomplete placeholder="Describe the problem">
  <web-ui-textarea slot="trigger" rows="3"></web-ui-textarea>
  <web-ui-option value="bug" label="Bug"></web-ui-option>
  <web-ui-option value="feature" label="Feature"></web-ui-option>
</web-ui-autocomplete>
```

`variant`, `prefix`, `suffix`, and default input properties do not affect a custom trigger—configure the custom trigger directly (the dropdown panel always keeps its glass surface). While a custom trigger is in use, the trigger wrapper `<div>` inside the shadow DOM carries `data-custom-trigger` and the overlay always anchors to the trigger element; the host itself does not carry `data-custom-trigger`, so outside styles cannot select it. The component's `focus()` and `blur()` delegate to the active trigger: `web-ui-input` and `web-ui-textarea` land focus on their inner native control, whereas a custom trigger without its own focus redirection receives focus on the trigger element itself. Single-line custom triggers keep standard Enter and ArrowUp/ArrowDown navigation, whereas a multiline `<textarea>` trigger keeps Enter as a newline and moves the text caret with ArrowUp/ArrowDown while open (select options with a pointer, and close with Escape or blur when `focus` is enabled).

### How does allow-custom-value behave with Enter and disabled options?

With `allow-custom-value` enabled, pressing Enter when no option is active submits the raw untrimmed input text, closes the panel, dispatches `change`, and leaves `selected-value` empty—even if filtering left nothing to show and the panel stayed closed. The component never creates options on its own, and typing text that matches a disabled option does not select it. Both `disabled` and `readonly` pass `required` validation.

### How do portal panels handle CSS custom properties?

When `portal` is enabled, the panel reads `--wui-autocomplete-max-width`, `--wui-autocomplete-max-height`, and `--wui-overlay-min-width` from the host when created. After updating these variables on the host, reopen the panel for the changes to take effect.
