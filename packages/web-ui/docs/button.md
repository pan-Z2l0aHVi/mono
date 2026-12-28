# Button

English | [简体中文](./button.CN.md)

Triggers an immediate action such as submitting a form, opening a dialog, or toggling state.

## Samples

### Variants

Use `variant` to choose the visual hierarchy (`primary`, `secondary`, `ghost`, `danger`, or `glass` by default).

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button variant="primary">Primary</web-ui-button>
      <web-ui-button variant="secondary">Secondary</web-ui-button>
      <web-ui-button variant="ghost">Ghost</web-ui-button>
      <web-ui-button variant="danger">Danger</web-ui-button>
      <web-ui-button variant="glass">Glass</web-ui-button>
      <web-ui-button>No variant (also glass)</web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button variant="primary">Primary</web-ui-button>
    <web-ui-button variant="secondary">Secondary</web-ui-button>
    <web-ui-button variant="ghost">Ghost</web-ui-button>
    <web-ui-button variant="danger">Danger</web-ui-button>
    <web-ui-button variant="glass">Glass</web-ui-button>
    <web-ui-button>No variant (also glass)</web-ui-button>
  </div>
</template>
```

### Sizes

Set `size` with a bare pixel number or CSS length to adjust the button height (default `36px` via `--wui-control-size`).

```tsx
import { lucideSearch } from '@greypan/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button variant="primary" size="28">
        Small 28
      </web-ui-button>
      <web-ui-button variant="primary">Default 36</web-ui-button>
      <web-ui-button variant="primary" size="48">
        Large 48
      </web-ui-button>
      <web-ui-button icon size="48" aria-label="Large search">
        <web-ui-icon icon={lucideSearch} size={20}></web-ui-icon>
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button variant="primary" size="28">Small 28</web-ui-button>
    <web-ui-button variant="primary">Default 36</web-ui-button>
    <web-ui-button variant="primary" size="48">Large 48</web-ui-button>
    <web-ui-button icon size="48" aria-label="Large search">
      <web-ui-icon :icon="lucideSearch" :size="20"></web-ui-icon>
    </web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/icons'
</script>
```

### Width

Use `full` to span the parent width or `--wui-button-width` to assign a fixed width (`full` takes precedence when both are set).

```tsx
export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-5">
      <web-ui-button full variant="primary">
        full: fills the row
      </web-ui-button>

      <div className="grid w-full grid-cols-2 gap-2">
        <web-ui-button full variant="primary">
          full: fills this column
        </web-ui-button>
        <web-ui-button full>full: glass</web-ui-button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="secondary" className="[--wui-button-width:160px]">
          160px wide
        </web-ui-button>
        <web-ui-button variant="secondary" size="40" className="[--wui-button-width:220px]">
          40×220
        </web-ui-button>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col gap-5">
    <web-ui-button full variant="primary">full: fills the row</web-ui-button>

    <div class="grid w-full grid-cols-2 gap-2">
      <web-ui-button full variant="primary">full: fills this column</web-ui-button>
      <web-ui-button full>full: glass</web-ui-button>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button variant="secondary" class="[--wui-button-width:160px]">160px wide</web-ui-button>
      <web-ui-button variant="secondary" size="40" class="[--wui-button-width:220px]">40×220</web-ui-button>
    </div>
  </div>
</template>
```

### Prefix and suffix

Place icons or labels in the `prefix` and `suffix` slots on either side of the default label slot.

```tsx
import { lucideChevronLeft, lucideChevronRight, lucideSearch } from '@greypan/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-button variant="secondary">
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
        Search
      </web-ui-button>
      <web-ui-button variant="secondary">
        Next
        <web-ui-icon slot="suffix" icon={lucideChevronRight}></web-ui-icon>
      </web-ui-button>
      <web-ui-button variant="primary">
        <web-ui-icon slot="prefix" icon={lucideChevronLeft}></web-ui-icon>
        Back
        <span slot="suffix" className="opacity-60">
          Enter
        </span>
      </web-ui-button>
      <web-ui-button>
        <span slot="prefix">prefix</span>
        button
        <span slot="suffix">suffix</span>
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-button variant="secondary">
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
      Search
    </web-ui-button>
    <web-ui-button variant="secondary">
      Next
      <web-ui-icon slot="suffix" :icon="lucideChevronRight"></web-ui-icon>
    </web-ui-button>
    <web-ui-button variant="primary">
      <web-ui-icon slot="prefix" :icon="lucideChevronLeft"></web-ui-icon>
      Back
      <span slot="suffix" class="opacity-60">Enter</span>
    </web-ui-button>
    <web-ui-button>
      <span slot="prefix">prefix</span>
      button
      <span slot="suffix">suffix</span>
    </web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronLeft, lucideChevronRight, lucideSearch } from '@greypan/icons'
</script>
```

### Icon mode

Set `icon` to render a square icon-only button with the icon in the default slot and a descriptive `aria-label`.

```tsx
import { lucideSearch } from '@greypan/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button icon aria-label="Search">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="primary" aria-label="Search">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="secondary" aria-label="Search">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="ghost" aria-label="Search">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="danger" aria-label="Search">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="primary" loading aria-label="Loading">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon aria-label="Plus">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24">
          <path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z" />
        </svg>
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button icon aria-label="Search">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="primary" aria-label="Search">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="secondary" aria-label="Search">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="ghost" aria-label="Search">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="danger" aria-label="Search">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="primary" loading aria-label="Loading">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon aria-label="Plus">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24">
        <path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z" />
      </svg>
    </web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/icons'
</script>
```

### Disabled and loading

Both `disabled` and `loading` prevent interaction and remove the button from tab order, while `loading` displays a spinner.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [pending, setPending] = useState(false)

  return (
    <div className="flex flex-col items-start gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button disabled>Disabled</web-ui-button>
        <web-ui-button variant="primary" disabled>
          Disabled
        </web-ui-button>
        <web-ui-button loading>Loading</web-ui-button>
        <web-ui-button variant="primary" loading>
          Loading
        </web-ui-button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="primary" loading={pending} onClick={() => setPending(true)}>
          Save
        </web-ui-button>
        <web-ui-button variant="secondary" disabled={!pending} onClick={() => setPending(false)}>
          Stop waiting
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">
          loading: {pending ? 'true, the Save button cannot be clicked' : 'false'}
        </output>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-4">
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button disabled>Disabled</web-ui-button>
      <web-ui-button variant="primary" disabled>Disabled</web-ui-button>
      <web-ui-button loading>Loading</web-ui-button>
      <web-ui-button variant="primary" loading>Loading</web-ui-button>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button variant="primary" :loading="pending" @click="pending = true">Save</web-ui-button>
      <web-ui-button variant="secondary" :disabled="!pending" @click="pending = false">Stop waiting</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">
        loading: {{ pending ? 'true, the Save button cannot be clicked' : 'false' }}
      </output>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const pending = ref(false)
</script>
```

### Click and pressed state

Listen to the native `click` event directly on `<web-ui-button>` for pointer, Enter, and Space activations.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [clicks, setClicks] = useState(0)

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button variant="primary" onClick={() => setClicks(count => count + 1)}>
        Click me
      </web-ui-button>
      <web-ui-button variant="primary" disabled onClick={() => setClicks(count => count + 1)}>
        Disabled (clicks are not counted)
      </web-ui-button>
      <web-ui-button variant="primary" loading onClick={() => setClicks(count => count + 1)}>
        Loading (clicks are not counted)
      </web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">click: {clicks} times</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button variant="primary" @click="clicks += 1">Click me</web-ui-button>
    <web-ui-button variant="primary" disabled @click="clicks += 1">Disabled (clicks are not counted)</web-ui-button>
    <web-ui-button variant="primary" loading @click="clicks += 1">Loading (clicks are not counted)</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">click: {{ clicks }} times</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const clicks = ref(0)
</script>
```

### Form submit and reset

Set `type="submit"` or `type="reset"` to forward native submission and reset actions to the enclosing `<form>`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [submitted, setSubmitted] = useState('')

  return (
    <form
      className="flex flex-wrap items-center gap-3"
      onSubmit={event => {
        event.preventDefault()
        const nickname = new FormData(event.currentTarget).get('nickname')
        const submitter = (event.nativeEvent as SubmitEvent).submitter
        setSubmitted(
          `nickname=${typeof nickname === 'string' && nickname !== '' ? nickname : '(empty)'} · submitter=${
            submitter === null ? 'null' : 'non-null'
          }`
        )
      }}
    >
      <web-ui-input name="nickname" placeholder="Nickname"></web-ui-input>
      <web-ui-button type="submit" variant="primary">
        Submit
      </web-ui-button>
      <web-ui-button
        type="submit"
        variant="secondary"
        onClick={event => {
          event.preventDefault()
          setSubmitted('This click was preventDefault-ed; nothing was submitted')
        }}
      >
        Submit but blocked
      </web-ui-button>
      <web-ui-button type="reset" variant="ghost" onClick={() => setSubmitted('')}>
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
  <form class="flex flex-wrap items-center gap-3" @submit="onSubmit">
    <web-ui-input name="nickname" placeholder="Nickname"></web-ui-input>
    <web-ui-button type="submit" variant="primary">Submit</web-ui-button>
    <web-ui-button type="submit" variant="secondary" @click="onCancelledClick">Submit but blocked</web-ui-button>
    <web-ui-button type="reset" variant="ghost" @click="submitted = ''">Reset</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">
      {{ submitted === '' ? 'Not submitted yet' : submitted }}
    </output>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const submitted = ref('')

function onSubmit(event: Event) {
  event.preventDefault()
  const nickname = new FormData(event.currentTarget as HTMLFormElement).get('nickname')
  const submitter = (event as SubmitEvent).submitter
  submitted.value = `nickname=${
    typeof nickname === 'string' && nickname !== '' ? nickname : '(empty)'
  } · submitter=${submitter === null ? 'null' : 'non-null'}`
}

function onCancelledClick(event: MouseEvent) {
  event.preventDefault()
  submitted.value = 'This click was preventDefault-ed; nothing was submitted'
}
</script>
```

### CSS variables

Override spacing and color tokens directly on `<web-ui-button>` to customize padding, slot gaps, and state colors.

```tsx
import { lucideUpload } from '@greypan/icons'
import type { CSSProperties } from 'react'

const successOnly = {
  '--wui-button-color': '#09090b',
  '--wui-button-bg': 'var(--wui-color-success)'
} as CSSProperties

const fourStates = {
  '--wui-button-color': '#09090b',
  '--wui-button-bg': 'var(--wui-color-success)',
  '--wui-button-bg-hover': 'var(--wui-color-warning)',
  '--wui-button-bg-active': '#4ade80'
} as CSSProperties

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button variant="secondary" className="[--wui-button-px:28px] [--wui-button-gap:14px]">
        <web-ui-icon slot="prefix" icon={lucideUpload}></web-ui-icon>
        Wider padding and slot gap
      </web-ui-button>
      <web-ui-button variant="primary" style={successOnly}>
        Background only
      </web-ui-button>
      <web-ui-button variant="secondary" style={fourStates}>
        Four state colors
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button class="[--wui-button-px:28px] [--wui-button-gap:14px]" variant="secondary">
      <web-ui-icon slot="prefix" :icon="lucideUpload"></web-ui-icon>
      Wider padding and slot gap
    </web-ui-button>
    <web-ui-button :style="successOnly" variant="primary">Background only</web-ui-button>
    <web-ui-button :style="fourStates" variant="secondary">Four state colors</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideUpload } from '@greypan/icons'
import type { CSSProperties } from 'vue'

const successOnly = {
  '--wui-button-color': '#09090b',
  '--wui-button-bg': 'var(--wui-color-success)'
} as CSSProperties

const fourStates = {
  '--wui-button-color': '#09090b',
  '--wui-button-bg': 'var(--wui-color-success)',
  '--wui-button-bg-hover': 'var(--wui-color-warning)',
  '--wui-button-bg-active': '#4ade80'
} as CSSProperties
</script>
```

## API

### Props

| Name            | Description                                                                                                                                                                     | Type                                                         | Default    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------- |
| `variant`       | Visual variant; values outside the set fall back to `glass`.                                                                                                                    | `'primary' \| 'secondary' \| 'ghost' \| 'danger' \| 'glass'` | `'glass'`  |
| `disabled`      | Disabled state.                                                                                                                                                                 | `boolean`                                                    | `false`    |
| `loading`       | Loading state. Blocks interaction as well, and renders the spinner first.                                                                                                       | `boolean`                                                    | `false`    |
| `full`          | Fills the parent's width.                                                                                                                                                       | `boolean`                                                    | `false`    |
| `icon`          | Icon mode: the host becomes a square and the default slot is used wholesale as icon content.                                                                                    | `boolean`                                                    | `false`    |
| `size`          | Button height; bare numbers are interpreted as px, and CSS lengths such as `32px` and `1.5rem` are accepted. Inside `<web-ui-button-group>` it is unified to 30px by the group. | `string`                                                     | `''`       |
| `type`          | The native button's `type`; invalid values normalize to `button`.                                                                                                               | `'button' \| 'submit' \| 'reset'`                            | `'button'` |
| `aria-label`    | Accessible name.                                                                                                                                                                | `string \| null`                                             | `null`     |
| `aria-expanded` | Expanded state for assistive technology to read.                                                                                                                                | `string \| null`                                             | `null`     |
| `aria-pressed`  | Pressed state for toggle buttons, forwarded to the internal native button.                                                                                                      | `string \| null`                                             | `null`     |

### Slots

| Name      | Description                                                                                    |
| --------- | ---------------------------------------------------------------------------------------------- |
| `default` | Label text; in `icon` mode the whole slot is icon content.                                     |
| `prefix`  | Icon or marker to the left of the label; not rendered in `icon` mode.                          |
| `suffix`  | Icon or marker to the right of the label; an empty side produces no box, so it takes no `gap`. |

### CSS Custom Properties

| Name                     | Description                                                                                                                                                                                                                                                                                                                                                                             | Default              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `--wui-button-width`     | Button width; taken over by `100%` when `full` is set.                                                                                                                                                                                                                                                                                                                                  | `max-content`        |
| `--wui-button-px`        | Horizontal padding.                                                                                                                                                                                                                                                                                                                                                                     | `var(--wui-space-3)` |
| `--wui-button-gap`       | Gap between the prefix / label / suffix parts.                                                                                                                                                                                                                                                                                                                                          | `var(--wui-space-2)` |
| `--wui-button-color`     | Button text color, following the variant.                                                                                                                                                                                                                                                                                                                                               | Depends on variant   |
| `--wui-button-bg`        | Button background color, following the variant.                                                                                                                                                                                                                                                                                                                                         | Depends on variant   |
| `--wui-button-bg-hover`  | Hover background color, effective only under `(hover: hover) and (pointer: fine)`; for primary / secondary it is derived from `--wui-button-bg`, for danger from `--wui-button-color`.                                                                                                                                                                                                  | Depends on variant   |
| `--wui-button-bg-active` | Pressed background color, effective on `:active` when not disabled (glass variant also switches to active brightness), regardless of pointer device; `aria-expanded="true"` only conveys expanded semantics and does not change the resting background, hover, or pressed feedback. For primary / secondary it is derived from `--wui-button-bg`, for danger from `--wui-button-color`. | Depends on variant   |
| `--wui-button-cursor`    | Cursor style on the inner button (for example `pointer` for navigation actions); disabled state stays `not-allowed` via `:disabled`.                                                                                                                                                                                                                                                    | `default`            |

## FAQ

### How do disabled, loading, and aria-disabled affect interaction?

`disabled`, `loading`, and an enclosing `<fieldset disabled>` all disable the underlying native button: clicks and form actions are blocked and the control leaves tab order. `aria-disabled` is neither read nor forwarded, so setting it manually on the host does not block clicks.

### How does icon mode interact with loading, prefix/suffix, and accessibility?

In `icon` mode, the host renders as a square (unless overridden by `full` or `--wui-button-width`), `prefix` and `suffix` are not rendered, and you should provide an `aria-label` so screen readers do not announce an empty button. When `loading` is also set, the spinner replaces the default slot completely; outside `icon` mode, `loading` renders the spinner before the label in place of `prefix` while keeping the label and `suffix`.

### How do submit and reset buttons work inside a form?

`type="submit"` and `type="reset"` forward the action to the enclosing `<form>` after all synchronous `click` listeners have run, so calling `event.preventDefault()` on the button's `click` cancels the submission or reset. `<web-ui-button>` never contributes a value to `FormData`, and `SubmitEvent.submitter` is always `null`.

### Why do inherited CSS color variables not override button colors?

Because each variant declares `--wui-button-color`, `--wui-button-bg`, `--wui-button-bg-hover`, and `--wui-button-bg-active` directly on the host, inherited values from ancestors do not override them—set these variables on the `<web-ui-button>` host itself (or via inline `style`). For `primary` and `secondary`, hover and active backgrounds derive automatically from `--wui-button-bg`, and for `danger` the tinted surface and states derive from `--wui-color-danger-tint`; for `glass`, supply `--wui-button-bg-hover` and `--wui-button-bg-active` manually when changing `--wui-button-bg`, and target `::part(button)` when you need direct access to the inner native button.

### How are invalid variant/type values and ARIA attributes handled?

Unsupported `variant` values fall back to `glass`, and unsupported `type` values normalize to `button`. `aria-label`, `aria-expanded`, `aria-pressed`, and `tabindex` are delegated to the internal native button, while other ARIA attributes such as `aria-controls` remain on the host element. Labels do not wrap; when the host width is constrained they truncate with an ellipsis while prefix and suffix icons remain visible.
