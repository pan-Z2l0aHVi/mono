# Segmented

English | [简体中文](./segmented.CN.md)

Single-select segmented button group with `<web-ui-segmented-trigger>` children, supporting click, keyboard, drag selection, and native `<form>` integration.

## Samples

### Basic controlled

Bind `value` and listen to `input` to control the selected `<web-ui-segmented-trigger>`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [day, setDay] = useState('wed')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-segmented aria-label="Weekday" value={day} onInput={event => setDay(event.currentTarget.value)}>
        <web-ui-segmented-trigger value="mon">Mon</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="tue">Tue</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="wed">Wed</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="thu">Thu</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="fri">Fri</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output className="text-sm text-(--wui-color-text-secondary)">Selected: {day}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-segmented aria-label="Weekday" :value="day" @input="day = $event.currentTarget.value">
      <web-ui-segmented-trigger value="mon">Mon</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="tue">Tue</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="wed">Wed</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="thu">Thu</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="fri">Fri</web-ui-segmented-trigger>
    </web-ui-segmented>
    <output class="text-sm text-(--wui-color-text-secondary)">Selected: {{ day }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const day = ref('wed')
</script>
```

### Variant comparison

Compare the `inset` (default) and `raised` track-and-indicator surface variants.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [insetView, setInsetView] = useState('week')
  const [raisedView, setRaisedView] = useState('week')

  return (
    <div className="flex flex-wrap items-start gap-8">
      <div className="flex flex-col items-start gap-3">
        <span className="text-sm text-(--wui-color-text-secondary)">inset (default)</span>
        <web-ui-segmented
          value={insetView}
          aria-label="Inset time granularity"
          onInput={event => setInsetView(event.currentTarget.value)}
        >
          <web-ui-segmented-trigger value="day">Day</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="week">Week</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="month">Month</web-ui-segmented-trigger>
        </web-ui-segmented>
        <output className="text-sm text-(--wui-color-text-secondary)">Selected: {insetView}</output>
      </div>

      <div className="flex flex-col items-start gap-3">
        <span className="text-sm text-(--wui-color-text-secondary)">raised</span>
        <web-ui-segmented
          variant="raised"
          aria-label="Raised time granularity"
          value={raisedView}
          onInput={event => setRaisedView(event.currentTarget.value)}
        >
          <web-ui-segmented-trigger value="day">Day</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="week">Week</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="month">Month</web-ui-segmented-trigger>
        </web-ui-segmented>
        <output className="text-sm text-(--wui-color-text-secondary)">Selected: {raisedView}</output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-start gap-8">
    <div class="flex flex-col items-start gap-3">
      <span class="text-sm text-(--wui-color-text-secondary)">inset (default)</span>
      <web-ui-segmented
        :value="insetView"
        aria-label="Inset time granularity"
        @input="insetView = $event.currentTarget.value"
      >
        <web-ui-segmented-trigger value="day">Day</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="week">Week</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="month">Month</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output class="text-sm text-(--wui-color-text-secondary)">Selected: {{ insetView }}</output>
    </div>

    <div class="flex flex-col items-start gap-3">
      <span class="text-sm text-(--wui-color-text-secondary)">raised</span>
      <web-ui-segmented
        variant="raised"
        aria-label="Raised time granularity"
        :value="raisedView"
        @input="raisedView = $event.currentTarget.value"
      >
        <web-ui-segmented-trigger value="day">Day</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="week">Week</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="month">Month</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output class="text-sm text-(--wui-color-text-secondary)">Selected: {{ raisedView }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const insetView = ref('week')
const raisedView = ref('week')
</script>
```

### Item and group disabled

Disable a single trigger with `disabled` on the item, or lock the whole group with `disabled` on `<web-ui-segmented>`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('list')
  const [lockedView] = useState('list')

  return (
    <div className="flex flex-wrap items-start gap-8">
      <div className="flex flex-col items-start gap-3">
        <span className="text-sm text-(--wui-color-text-secondary)">Item disabled</span>
        <web-ui-segmented
          value={view}
          aria-label="Item disabled view"
          onInput={event => setView(event.currentTarget.value)}
        >
          <web-ui-segmented-trigger value="list">List</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="grid" disabled>
            Grid
          </web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="board">Board</web-ui-segmented-trigger>
        </web-ui-segmented>
        <output className="text-sm text-(--wui-color-text-secondary)">Selected: {view}</output>
      </div>

      <div className="flex flex-col items-start gap-3">
        <span className="text-sm text-(--wui-color-text-secondary)">Group disabled</span>
        <web-ui-segmented disabled aria-label="Group disabled view" value={lockedView}>
          <web-ui-segmented-trigger value="list">List</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="grid">Grid</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="board">Board</web-ui-segmented-trigger>
        </web-ui-segmented>
        <output className="text-sm text-(--wui-color-text-secondary)">Selected: {lockedView} (not switchable)</output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-start gap-8">
    <div class="flex flex-col items-start gap-3">
      <span class="text-sm text-(--wui-color-text-secondary)">Item disabled</span>
      <web-ui-segmented :value="view" aria-label="Item disabled view" @input="view = $event.currentTarget.value">
        <web-ui-segmented-trigger value="list">List</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="grid" disabled>Grid</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="board">Board</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output class="text-sm text-(--wui-color-text-secondary)">Selected: {{ view }}</output>
    </div>

    <div class="flex flex-col items-start gap-3">
      <span class="text-sm text-(--wui-color-text-secondary)">Group disabled</span>
      <web-ui-segmented disabled aria-label="Group disabled view" :value="lockedView">
        <web-ui-segmented-trigger value="list">List</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="grid">Grid</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="board">Board</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output class="text-sm text-(--wui-color-text-secondary)">Selected: {{ lockedView }} (not switchable)</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const view = ref('list')
const lockedView = ref('list')
</script>
```

### Icon-only

Provide an `aria-label` on each icon-only `<web-ui-segmented-trigger>` so every option remains accessible.

```tsx
import { lucideLayoutGrid, lucideList, lucideSettings } from '@greypan/icons'
import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('grid')

  return (
    <web-ui-segmented aria-label="View mode" value={view} onInput={event => setView(event.currentTarget.value)}>
      <web-ui-segmented-trigger value="grid" aria-label="Grid view">
        <web-ui-icon icon={lucideLayoutGrid}></web-ui-icon>
      </web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="list" aria-label="List view">
        <web-ui-icon icon={lucideList}></web-ui-icon>
      </web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="settings" aria-label="Settings view">
        <web-ui-icon icon={lucideSettings}></web-ui-icon>
      </web-ui-segmented-trigger>
    </web-ui-segmented>
  )
}
```

```vue
<template>
  <web-ui-segmented aria-label="View mode" :value="view" @input="view = $event.currentTarget.value">
    <web-ui-segmented-trigger value="grid" aria-label="Grid view">
      <web-ui-icon :icon="lucideLayoutGrid"></web-ui-icon>
    </web-ui-segmented-trigger>
    <web-ui-segmented-trigger value="list" aria-label="List view">
      <web-ui-icon :icon="lucideList"></web-ui-icon>
    </web-ui-segmented-trigger>
    <web-ui-segmented-trigger value="settings" aria-label="Settings view">
      <web-ui-icon :icon="lucideSettings"></web-ui-icon>
    </web-ui-segmented-trigger>
  </web-ui-segmented>
</template>

<script setup lang="ts">
import { lucideLayoutGrid, lucideList, lucideSettings } from '@greypan/icons'
import { ref } from 'vue'

const view = ref('grid')
</script>
```

### Form field

Submit the selected value under `name` in `FormData` and restore the initial value with `form.reset()`.

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')
  const [day, setDay] = useState('wed')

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
      <web-ui-segmented
        name="day"
        aria-label="Weekday"
        value={day}
        onInput={event => setDay(event.currentTarget.value)}
      >
        <web-ui-segmented-trigger value="mon">Mon</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="tue">Tue</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="wed">Wed</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="thu">Thu</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="fri">Fri</web-ui-segmented-trigger>
      </web-ui-segmented>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button type="submit">Submit</web-ui-button>
        <web-ui-button
          onClick={() => {
            formRef.current?.reset()
            setSubmitted('')
            setDay('wed')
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
    <web-ui-segmented name="day" aria-label="Weekday" :value="day" @input="day = $event.currentTarget.value">
      <web-ui-segmented-trigger value="mon">Mon</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="tue">Tue</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="wed">Wed</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="thu">Thu</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="fri">Fri</web-ui-segmented-trigger>
    </web-ui-segmented>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button type="submit">Submit</web-ui-button>
      <web-ui-button @click="reset">Reset</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">
        {{ submitted === '' ? 'Not submitted yet' : submitted }}
      </output>
    </div>
  </form>
</template>

<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'

const submitted = ref('')
const day = ref('wed')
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
  day.value = 'wed'
}
</script>
```

### input and change

User switches dispatch `input` followed by `change`, while programmatic `value` updates fire neither.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('week')
  const [inputCount, setInputCount] = useState(0)
  const [changeCount, setChangeCount] = useState(0)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-segmented
        value={view}
        aria-label="Event counter time granularity"
        onInput={event => {
          setView(event.currentTarget.value)
          setInputCount(count => count + 1)
        }}
        onChange={event => {
          setView(event.currentTarget.value)
          setChangeCount(count => count + 1)
        }}
      >
        <web-ui-segmented-trigger value="day">Day</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="week">Week</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="month">Month</web-ui-segmented-trigger>
      </web-ui-segmented>
      <output className="text-sm text-(--wui-color-text-secondary)">
        input: {inputCount} / change: {changeCount} · current: {view}
      </output>
      <web-ui-button onClick={() => setView('month')}>Set to "Month" externally</web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-segmented :value="view" aria-label="Event counter time granularity" @input="onInput" @change="onChange">
      <web-ui-segmented-trigger value="day">Day</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="week">Week</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="month">Month</web-ui-segmented-trigger>
    </web-ui-segmented>
    <output class="text-sm text-(--wui-color-text-secondary)">
      input: {{ inputCount }} / change: {{ changeCount }} · current: {{ view }}
    </output>
    <web-ui-button @click="view = 'month'">Set to "Month" externally</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import type { WebUiEvent, WebUiSegmented } from '@greypan/web-ui'
import { ref } from 'vue'

const view = ref('week')
const inputCount = ref(0)
const changeCount = ref(0)

function onInput(event: WebUiEvent<WebUiSegmented, 'input'>) {
  view.value = event.currentTarget.value
  inputCount.value += 1
}

function onChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  view.value = event.currentTarget.value
  changeCount.value += 1
}
</script>
```

## API

### Props

| Name         | Description                                                                                                                                                                    | Type                  | Default   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- | --------- |
| `name`       | Form field name.                                                                                                                                                               | `string`              | `''`      |
| `variant`    | Material variant: `inset` (default) or `raised`.                                                                                                                               | `'inset' \| 'raised'` | `'inset'` |
| `disabled`   | Disables every trigger.                                                                                                                                                        | `boolean`             | `false`   |
| `full`       | Stretches the track to fill its container and distributes all triggers equally.                                                                                                | `boolean`             | `false`   |
| `required`   | Reflects the attribute only; not part of validation.                                                                                                                           | `boolean`             | `false`   |
| `aria-label` | Accessible name of the group; `aria-labelledby` cannot resolve across the component boundary, and the name is forwarded to the `role="listbox"` element inside the shadow DOM. | `string`              | -         |
| `value`      | Currently selected value.                                                                                                                                                      | `string`              | `''`      |

### Events

| Name     | Description                                                                            |
| -------- | -------------------------------------------------------------------------------------- |
| `input`  | Fired when the selection changes through a user click, keyboard, or the end of a drag. |
| `change` | Dispatched as a pair with `input`, once each per switch.                               |

### Slots

| Name      | Description                                     |
| --------- | ----------------------------------------------- |
| `default` | Projects `<web-ui-segmented-trigger>` children. |

### CSS Variables

| Name                           | Description                                                                                                                                    | Default  |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `--wui-segmented-trigger-flex` | Controls the `flex` property of slotted `<web-ui-segmented-trigger>` items when `full` is set; use `1 1 auto` for content-proportional widths. | `1 1 0%` |

## FAQ

### How do keyboard navigation and dragging work?

Tab focuses the selected trigger (or the first enabled trigger when unselected), and only that item participates in the tab order. `ArrowLeft` / `ArrowRight` cycle focus and selection across enabled triggers, `Home` / `End` jump to the first / last enabled trigger (skipping disabled items), and `ArrowUp` / `ArrowDown` do not move focus. Holding the current item and dragging horizontally slides the indicator (matching the width of the nearest option on variable-width triggers) and snaps on release or fast flick, with `touch-action: none` preventing scroll interruption on touch devices.

### Why should I use aria-label instead of aria-labelledby?

`aria-label` is forwarded to the internal `role="listbox"` element inside the shadow DOM. `aria-labelledby` IDREFs cannot resolve across the shadow DOM boundary, so use `aria-label` to name the group.

### How do inset, raised, pressed states, and label colors differ?

`inset` (default; invalid values fall back to `inset`) embeds the indicator in a bordered track, while `raised` floats the indicator above a borderless track. Both share the same translucent glass pressed/drag indicator state and use `--wui-color-text` for all labels (selection is indicated by the indicator rather than accent-colored text).

### How do group disabled and programmatic value updates behave?

Setting `disabled` on `<web-ui-segmented>` applies an inherited disabled state to all triggers without rewriting each trigger's own `disabled` attribute, removing them from the tab order and blocking interaction. Updating `value` programmatically syncs trigger `checked` states and moves the indicator without dispatching `input` or `change`.

### How does form integration work?

When `name` is set, the selected value enters `FormData` under that field name (nothing is submitted when unselected), and `form.reset()` restores the initial mount value. `required` reflects the attribute only and does not participate in native validation.
