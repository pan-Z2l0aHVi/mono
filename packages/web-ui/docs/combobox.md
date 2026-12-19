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

## API

### Properties / Attributes

| Property           | Attribute            | Type                                | Default          | Description                                                                                                                                                       |
| ------------------ | -------------------- | ----------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`            | — (property only)    | `string[]`                          | `[]`             | Selected token values in insertion order. Getter returns a shallow copy; setter deduplicates and ignores non-arrays.                                              |
| `inputValue`       | `input-value`        | `string`                            | `''`             | Current filter/search text in the inline `<input>`.                                                                                                               |
| `placeholder`      | `placeholder`        | `string`                            | `''`             | Placeholder text shown when `value` is empty.                                                                                                                     |
| `filter`           | `filter`             | `'none' \| 'prefix' \| 'contains'`  | `'contains'`     | Client-side option filtering mode.                                                                                                                                |
| `filterSelected`   | `filter-selected`    | `boolean`                           | `false`          | Hides already-selected options from the dropdown (closes panel when no visible candidates remain).                                                                |
| `allowCustomValue` | `allow-custom-value` | `boolean`                           | `false`          | Allows pressing `Enter` to create a custom token from trimmed non-empty input (skips IME composition).                                                            |
| `disabled`         | `disabled`           | `boolean`                           | `false`          | Disables the control.                                                                                                                                             |
| `readonly`         | `readonly`           | `boolean`                           | `false`          | Prevents opening and any add/remove/clear mutations; hides `clearable` and token `×`.                                                                             |
| `required`         | `required`           | `boolean`                           | `false`          | Requires `value.length > 0` for form validation (passes when `readonly` or `disabled`).                                                                           |
| `clearable`        | `clearable`          | `boolean`                           | `false`          | Clears both `value` and `inputValue` on click.                                                                                                                    |
| `full`             | `full`               | `boolean`                           | `false`          | Expands control width to `100%`.                                                                                                                                  |
| `variant`          | `variant`            | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`        | Visual surface variant.                                                                                                                                           |
| `maxTags`          | `max-tags`           | `number \| undefined`               | `undefined`      | Optional hard cap on visible tokens before folding into `+N`.                                                                                                     |
| `portal`           | `portal`             | `boolean`                           | `false`          | Renders the dropdown overlay in a portal (`+N` popover always uses portal to avoid single-line clipping).                                                         |
| `placement`        | `placement`          | `Placement`                         | `'bottom-start'` | Floating panel placement.                                                                                                                                         |
| `noScrollLock`     | `no-scroll-lock`     | `boolean`                           | `false`          | Disables page scroll locking while open.                                                                                                                          |
| `overlayContainer` | —                    | `OverlayContainer`                  | `undefined`      | Custom portal mount container (element or resolver function).                                                                                                     |
| `trigger`          | `trigger`            | `string`                            | `'click'`        | Overlay trigger gestures (`click`, `hover`, `focus`, `none`).                                                                                                     |
| `name`             | `name`               | `string`                            | `''`             | Form field name; appends one `FormData` entry per selected value.                                                                                                 |
| `open`             | `open`               | `boolean`                           | `false`          | Declarative open state (does not emit `open-change`).                                                                                                             |
| `ariaLabel`        | `aria-label`         | `string \| null`                    | `null`           | Accessible name forwarded to `<input role="combobox">`.                                                                                                           |
| `ariaLabelledby`   | `aria-labelledby`    | `string \| undefined`               | `undefined`      | Accessible labelledby ID reference(s).                                                                                                                            |
| `ariaLabels`       | —                    | `TokenSelectionAriaLabels`          | `undefined`      | Overrides built-in accessible labels (`clear`, `removeToken`, `tokenFocused`, `tokenAdded`, `tokenRemoved`, `tokensCleared`, `overflowTokens`, `selectedTokens`). |

### Events

| Event                | React 19 Prop          | Detail              | Description                                                                                |
| -------------------- | ---------------------- | ------------------- | ------------------------------------------------------------------------------------------ |
| `input`              | `onInput`              | —                   | Fired only when `value: string[]` changes via user interaction.                            |
| `change`             | `onChange`             | —                   | Fired only when `value: string[]` changes via user interaction.                            |
| `input-value-change` | `oninput-value-change` | `{ value: string }` | Fired when filter text changes via typing or is cleared after selecting/creating/clearing. |
| `open-change`        | `onopen-change`        | `{ open: boolean }` | Fired when dropdown open state changes.                                                    |

### Methods

| Method   | Signature                                   | Description                                 |
| -------- | ------------------------------------------- | ------------------------------------------- |
| `show`   | `(options?: { instant?: boolean }) => void` | Programmatically opens the dropdown panel.  |
| `hide`   | `(options?: { instant?: boolean }) => void` | Programmatically closes the dropdown panel. |
| `toggle` | `(options?: { instant?: boolean }) => void` | Toggles the dropdown panel open state.      |

### CSS Custom Properties

| Name                            | Description                                          | Default                           |
| ------------------------------- | ---------------------------------------------------- | --------------------------------- |
| `--wui-input-width`             | Control width (overridden by `full`)                 | `280px`                           |
| `--wui-combobox-max-width`      | Maximum dropdown width                               | `500px`                           |
| `--wui-combobox-max-height`     | Maximum height of the scrolling dropdown area        | `280px`                           |
| `--wui-overlay-min-width`       | Minimum dropdown width                               | `200px`                           |
| `--wui-combobox-bg`             | Control background color                             | Depends on variant                |
| `--wui-token-height`            | Selected token and `+N` capsule height               | `24px`                            |
| `--wui-token-font-size`         | Selected token and `+N` font size                    | `12px`                            |
| `--wui-token-gap`               | Gap between selected tokens                          | `var(--wui-space-1, 4px)`         |
| `--wui-token-bg`                | Resting token and `+N` capsule background            | `7%` of `--wui-color-text`        |
| `--wui-token-color`             | Resting token text color                             | `var(--wui-color-text)`           |
| `--wui-token-highlight-bg`      | Pending-delete / highlighted token background        | `16%` of `--wui-color-accent`     |
| `--wui-token-highlight-color`   | Pending-delete / highlighted token text & icon color | `var(--wui-color-accent)`         |
| `--wui-token-overflow-color`    | `+N` overflow badge text color                       | `var(--wui-color-text-secondary)` |
| `--wui-token-popover-max-width` | Maximum width of the `+N` capsule popover list       | `min(85vw, 320px)`                |
