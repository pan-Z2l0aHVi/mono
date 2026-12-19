# Combobox

English | [简体中文](./combobox.CN.md)

An Apple HIG Token Field-inspired searchable multi-select combobox with single-line inline tokens, automatic `+N` folding, two-step `Backspace` deletion, `filter-selected`, and `allow-custom-value`.

## Samples

### Basic Token Field

Selected items (`value: string[]`) and filter text (`inputValue: string`) are decoupled: `input`/`change` fire only when `value` changes, while typing emits `input-value-change` (in React 19, bind via `oninput-value-change`).

```tsx
import { lucideSearch, lucideUser } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [selected, setSelected] = useState<string[]>(['juan'])
  const [query, setQuery] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-combobox
        aria-label="Search team and topics"
        className="[--wui-input-width:280px]"
        value={selected}
        input-value={query}
        placeholder="Search or add..."
        clearable
        allow-custom-value
        onChange={event => setSelected(event.currentTarget.value)}
        oninput-value-change={event => setQuery(event.detail.value)}
      >
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
        <web-ui-option value="juan" label="Juan Chavez">
          <web-ui-icon slot="prefix" icon={lucideUser}></web-ui-icon>
        </web-ui-option>
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="eng" label="Engineering"></web-ui-option>
      </web-ui-combobox>
      <output className="text-sm text-(--wui-color-text-secondary)">
        Tokens: {selected.join(', ') || '(empty)'} · Query: {query || '(empty)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-combobox
      aria-label="Search team and topics"
      class="[--wui-input-width:280px]"
      :value="selected"
      :input-value="query"
      placeholder="Search or add..."
      clearable
      allow-custom-value
      @change="selected = $event.currentTarget.value"
      @input-value-change="query = $event.detail.value"
    >
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
      <web-ui-option value="juan" label="Juan Chavez">
        <web-ui-icon slot="prefix" :icon="lucideUser"></web-ui-icon>
      </web-ui-option>
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="eng" label="Engineering"></web-ui-option>
    </web-ui-combobox>
    <output class="text-sm text-(--wui-color-text-secondary)">
      Tokens: {{ selected.join(', ') || '(empty)' }} · Query: {{ query || '(empty)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch, lucideUser } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const selected = ref<string[]>(['juan'])
const query = ref('')
</script>
```

### Hide Selected Options

Enable `filter-selected` to hide already-selected options from the dropdown. When all matching options are already selected and no visible candidates remain, the dropdown closes automatically.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [tags, setTags] = useState<string[]>(['design'])

  return (
    <web-ui-combobox
      aria-label="Tags"
      className="[--wui-input-width:260px]"
      value={tags}
      filter-selected
      clearable
      onChange={event => setTags(event.currentTarget.value)}
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
    </web-ui-combobox>
  )
}
```

```vue
<template>
  <web-ui-combobox
    aria-label="Tags"
    class="[--wui-input-width:260px]"
    :value="tags"
    filter-selected
    clearable
    @change="tags = $event.currentTarget.value"
  >
    <web-ui-option value="design" label="Design"></web-ui-option>
    <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
  </web-ui-combobox>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const tags = ref<string[]>(['design'])
</script>
```

### Surface Variants, Readonly & Disabled

Supports `glass` (default), `secondary`, and `ghost` surface variants, plus `readonly` (hides remove/clear buttons and prevents editing) and `disabled`.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [secondaryVal, setSecondaryVal] = useState<string[]>(['design'])
  const [ghostVal, setGhostVal] = useState<string[]>(['frontend'])

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-combobox
        aria-label="Secondary variant"
        variant="secondary"
        value={secondaryVal}
        onChange={event => setSecondaryVal(event.currentTarget.value)}
      >
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox
        aria-label="Ghost variant"
        variant="ghost"
        value={ghostVal}
        onChange={event => setGhostVal(event.currentTarget.value)}
      >
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox aria-label="Readonly example" value={['design', 'frontend']} readonly>
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox aria-label="Disabled example" value={['design']} disabled>
        <web-ui-option value="design" label="Design"></web-ui-option>
      </web-ui-combobox>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-combobox
      aria-label="Secondary variant"
      variant="secondary"
      :value="secondaryVal"
      @change="secondaryVal = $event.currentTarget.value"
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox
      aria-label="Ghost variant"
      variant="ghost"
      :value="ghostVal"
      @change="ghostVal = $event.currentTarget.value"
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox aria-label="Readonly example" :value="['design', 'frontend']" readonly>
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox aria-label="Disabled example" :value="['design']" disabled>
      <web-ui-option value="design" label="Design"></web-ui-option>
    </web-ui-combobox>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const secondaryVal = ref<string[]>(['design'])
const ghostVal = ref<string[]>(['frontend'])
</script>
```

### Overflow Folding & Custom Token Styles

Limit visible tokens with `max-tags` and customize `--wui-token-*` variables; overrides are automatically forwarded to the portaled `+N` capsule popover.

```tsx
import { lucideCode, lucidePalette, lucideUser } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [members, setMembers] = useState<string[]>(['juan', 'design', 'eng'])

  return (
    <web-ui-combobox
      aria-label="Project members"
      className="[--wui-input-width:280px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
      value={members}
      max-tags={1}
      clearable
      onChange={event => setMembers(event.currentTarget.value)}
    >
      <web-ui-option value="juan" label="Juan Chavez">
        <web-ui-icon slot="prefix" icon={lucideUser}></web-ui-icon>
      </web-ui-option>
      <web-ui-option value="design" label="Design">
        <web-ui-icon slot="prefix" icon={lucidePalette}></web-ui-icon>
      </web-ui-option>
      <web-ui-option value="eng" label="Engineering">
        <web-ui-icon slot="prefix" icon={lucideCode}></web-ui-icon>
      </web-ui-option>
    </web-ui-combobox>
  )
}
```

```vue
<template>
  <web-ui-combobox
    aria-label="Project members"
    class="[--wui-input-width:280px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
    :value="members"
    :max-tags="1"
    clearable
    @change="members = $event.currentTarget.value"
  >
    <web-ui-option value="juan" label="Juan Chavez">
      <web-ui-icon slot="prefix" :icon="lucideUser"></web-ui-icon>
    </web-ui-option>
    <web-ui-option value="design" label="Design">
      <web-ui-icon slot="prefix" :icon="lucidePalette"></web-ui-icon>
    </web-ui-option>
    <web-ui-option value="eng" label="Engineering">
      <web-ui-icon slot="prefix" :icon="lucideCode"></web-ui-icon>
    </web-ui-option>
  </web-ui-combobox>
</template>

<script setup lang="ts">
import { lucideCode, lucidePalette, lucideUser } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const members = ref<string[]>(['juan', 'design', 'eng'])
</script>
```

## API

### Properties / Attributes

| Property           | Attribute            | Type                                | Default          | Description                                                                                                                                                    |
| ------------------ | -------------------- | ----------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`            | — (property only)    | `string[]`                          | `[]`             | Selected token values in insertion order. Getter returns a shallow copy; setter deduplicates and ignores non-arrays.                                           |
| `inputValue`       | `input-value`        | `string`                            | `''`             | Current filter/search text in the inline `<input>`.                                                                                                            |
| `placeholder`      | `placeholder`        | `string`                            | `''`             | Placeholder text shown when `value` is empty.                                                                                                                  |
| `filter`           | `filter`             | `'none' \| 'prefix' \| 'contains'`  | `'contains'`     | Client-side option filtering mode.                                                                                                                             |
| `filterSelected`   | `filter-selected`    | `boolean`                           | `false`          | Hides already-selected options from the dropdown (closes panel when no visible candidates remain).                                                             |
| `allowCustomValue` | `allow-custom-value` | `boolean`                           | `false`          | Allows pressing `Enter` to create a custom token from trimmed non-empty input (skips IME composition).                                                         |
| `disabled`         | `disabled`           | `boolean`                           | `false`          | Disables the control.                                                                                                                                          |
| `readonly`         | `readonly`           | `boolean`                           | `false`          | Prevents opening, editing, or removing tokens; hides clear and `×` buttons.                                                                                    |
| `required`         | `required`           | `boolean`                           | `false`          | Requires at least one selected value for form validation (`readonly` / `disabled` bypasses).                                                                   |
| `clearable`        | `clearable`          | `boolean`                           | `false`          | Clears both `value` and `inputValue`.                                                                                                                          |
| `full`             | `full`               | `boolean`                           | `false`          | Expands control width to `100%`.                                                                                                                               |
| `variant`          | `variant`            | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`        | Visual surface variant.                                                                                                                                        |
| `maxTags`          | `max-tags`           | `number \| undefined`               | `undefined`      | Optional hard cap on visible tokens before folding into `+N`.                                                                                                  |
| `portal`           | `portal`             | `boolean`                           | `false`          | Renders the dropdown overlay in a portal (`+N` popover always uses portal to avoid single-line clipping).                                                      |
| `placement`        | `placement`          | `Placement`                         | `'bottom-start'` | Floating panel placement.                                                                                                                                      |
| `noScrollLock`     | `no-scroll-lock`     | `boolean`                           | `false`          | Disables page scroll locking while open.                                                                                                                       |
| `overlayContainer` | —                    | `OverlayContainer`                  | `undefined`      | Custom portal mount container (element or resolver function).                                                                                                  |
| `trigger`          | `trigger`            | `string`                            | `'click'`        | Overlay trigger gestures (`click`, `hover`, `focus`, `none`).                                                                                                  |
| `name`             | `name`               | `string`                            | `''`             | Form field name; submits one `FormData` entry per selected value.                                                                                              |
| `showDelay`        | `show-delay`         | `number`                            | `200`            | Hover/focus open delay in milliseconds (`0`–`5000`).                                                                                                           |
| `hideDelay`        | `hide-delay`         | `number`                            | `100`            | Hover/focus close delay in milliseconds (`0`–`5000`).                                                                                                          |
| `open`             | `open`               | `boolean`                           | `false`          | Declarative open state (does not emit `open-change`).                                                                                                          |
| `isOpen`           | — (read-only)        | `boolean`                           | `false`          | Current open state of the dropdown overlay.                                                                                                                    |
| `ariaLabel`        | `aria-label`         | `string \| null`                    | `null`           | Accessible label forwarded to the `<input role="combobox">`.                                                                                                   |
| `ariaLabelledby`   | `aria-labelledby`    | `string \| undefined`               | `undefined`      | Accessible `aria-labelledby` reference.                                                                                                                        |
| `ariaLabels`       | —                    | `TokenSelectionAriaLabels`          | `undefined`      | Overrides built-in English labels (`clear`, `removeToken`, `tokenFocused`, `tokenAdded`, `tokenRemoved`, `tokensCleared`, `overflowTokens`, `selectedTokens`). |

### Events

| Event                | React 19 prop          | Detail              | Description                                                                      |
| -------------------- | ---------------------- | ------------------- | -------------------------------------------------------------------------------- |
| `input`              | `onInput`              | —                   | Fired only when user interaction changes `value: string[]`.                      |
| `change`             | `onChange`             | —                   | Fired only when user interaction changes `value: string[]`.                      |
| `input-value-change` | `oninput-value-change` | `{ value: string }` | Fired when filter text changes via typing, selection, custom creation, or clear. |
| `open-change`        | `onopen-change`        | `{ open: boolean }` | Fired when dropdown visibility changes.                                          |

### Methods

| Method   | Signature                                   | Description                                            |
| -------- | ------------------------------------------- | ------------------------------------------------------ |
| `show`   | `(options?: { instant?: boolean }) => void` | Imperatively opens the dropdown.                       |
| `hide`   | `(options?: { instant?: boolean }) => void` | Imperatively closes the dropdown.                      |
| `toggle` | `(options?: { instant?: boolean }) => void` | Toggles dropdown visibility.                           |
| `focus`  | `(options?: FocusOptions) => void`          | Moves focus to the internal `<input role="combobox">`. |
| `blur`   | `() => void`                                | Blurs the internal input.                              |

### Slots

| Name      | Description                                                                          |
| --------- | ------------------------------------------------------------------------------------ |
| `default` | Option items (`<web-ui-option>`), optionally with `prefix` icons mirrored on tokens. |
| `prefix`  | Leading icon or element placed before the tokens and input.                          |
| `suffix`  | Trailing icon or element placed after the clear button.                              |

### CSS Custom Properties

| Name                            | Description                                        | Default                           |
| ------------------------------- | -------------------------------------------------- | --------------------------------- |
| `--wui-input-width`             | Control width (`100%` when `full` is set)          | `200px`                           |
| `--wui-combobox-max-width`      | Dropdown maximum width                             | `500px`                           |
| `--wui-combobox-max-height`     | Dropdown scroll area maximum height                | `280px`                           |
| `--wui-overlay-min-width`       | Dropdown minimum width                             | `200px`                           |
| `--wui-combobox-bg`             | Control background override                        | Variant default                   |
| `--wui-token-height`            | Selected token and `+N` capsule height             | `24px`                            |
| `--wui-token-font-size`         | Selected token and `+N` font size                  | `12px`                            |
| `--wui-token-gap`               | Gap between inline tokens                          | `var(--wui-space-1, 4px)`         |
| `--wui-token-bg`                | Resting token and `+N` background                  | `7%` text tint                    |
| `--wui-token-color`             | Resting token text color                           | `var(--wui-color-text)`           |
| `--wui-token-highlight-bg`      | Pending-delete highlighted token background        | `16%` accent tint                 |
| `--wui-token-highlight-color`   | Pending-delete highlighted token text & icon color | `var(--wui-color-accent)`         |
| `--wui-token-overflow-color`    | `+N` overflow badge text color                     | `var(--wui-color-text-secondary)` |
| `--wui-token-popover-max-width` | Max width of the `+N` popover capsule list         | `min(85vw, 320px)`                |
| `--wui-input-clear-color`       | Clear button icon color                            | `var(--wui-color-text-tertiary)`  |
| `--wui-input-clear-size`        | Clear button icon size                             | `20px`                            |
| `--wui-color-caret`             | Inline input text caret color                      | `var(--wui-color-accent)`         |

### Behavior

- **`Enter` resolution & IME**: Pressing `Enter` is ignored during IME composition (`isComposing` / `keyCode === 229`). Otherwise it resolves in order: (1) active highlighted candidate option, (2) exact label match among enabled options, (3) custom token creation when `allow-custom-value` is set and trimmed input is non-empty, (4) single remaining filtered candidate.
- **Token cursor, two-step Backspace & Escape**: When the inline input is empty (or caret is at index `0`), `ArrowLeft` / `ArrowRight` navigates across visible inline tokens, and two-step `Backspace` (or `Delete` on a highlighted token) removes tokens; focus the `+N` button with `Tab` (or click/hover it) and press `Enter`, `Space`, or `ArrowDown` to open the overflow popover. Pressing `Escape` in the pending-delete state clears only the highlight and stops propagation so outer dialogs or drawers remain open.
- **Readonly `+N` preview**: In `readonly` mode, the dropdown cannot open and clear/`×` buttons are hidden, while clicking the `+N` overflow capsule still opens a read-only popover to inspect all selected tokens.
- **Form reset**: `form.reset()` clears both `value` (`[]`) and `inputValue` (`''`) and resets the active option index.

## FAQ

### Why does typing not fire `input` or `change`?

`input` and `change` are strictly reserved for changes to `value: string[]`. Subscribe to `input-value-change` (`oninput-value-change` in React 19 / `@input-value-change` in Vue) to track or control the filter query.

### Why didn't changing a CSS variable update an already-open portal dropdown?

When `portal` is enabled, the overlay panel copies relevant CSS custom properties from the host element when opened. Re-open the dropdown after changing host variables to pick up new values.
