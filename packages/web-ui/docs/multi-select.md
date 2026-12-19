# MultiSelect

English | [简体中文](./multi-select.CN.md)

A single-line multi-select dropdown control with borderless subtle-fill tokens, soft accent-tinted keyboard selection, automatic `+N` overflow folding into a keyboard-accessible capsule popover, and form integration.

## Samples

### Basic

Controls the selected values via the `value` property (`string[]`) and `change` event. Clicking an option toggles its selection without closing the panel.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [frameworks, setFrameworks] = useState<string[]>(['vue', 'react'])

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-multi-select
        aria-label="Frontend frameworks"
        value={frameworks}
        placeholder="Select frameworks"
        clearable
        onChange={event => setFrameworks(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="svelte" label="Svelte"></web-ui-option>
        <web-ui-option value="solid" label="Solid"></web-ui-option>
      </web-ui-multi-select>
      <output className="text-sm text-(--wui-color-text-secondary)">
        Selected: {frameworks.length ? frameworks.join(', ') : '(empty)'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-multi-select
      aria-label="Frontend frameworks"
      :value="frameworks"
      placeholder="Select frameworks"
      clearable
      @change="frameworks = $event.currentTarget.value"
    >
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="svelte" label="Svelte"></web-ui-option>
      <web-ui-option value="solid" label="Solid"></web-ui-option>
    </web-ui-multi-select>
    <output class="text-sm text-(--wui-color-text-secondary)">
      Selected: {{ frameworks.length ? frameworks.join(', ') : '(empty)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const frameworks = ref<string[]>(['vue', 'react'])
</script>
```

### Prefix Icons & Overflow Folding

Automatically reuses `<web-ui-option>`'s `slot="prefix"` icon inside selected tokens (supports `<web-ui-icon>` and inline `<svg>` inheriting `currentColor`; external scoped/Tailwind classes do not pierce Shadow DOM, and mutating `.icon` in-place on an existing `<web-ui-icon>` does not trigger `slotchange`). Overflow tokens collapse into a `+N` badge with a built-in popover (`trigger="hover,click,focus"`) rendering all selected items as interactive capsule tokens.

```tsx
import { lucideUser, lucidePalette, lucideCode } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [selected, setSelected] = useState<string[]>(['juan', 'design', 'eng'])

  return (
    <web-ui-multi-select
      aria-label="Assignees"
      value={selected}
      max-tags={2}
      clearable
      onChange={event => setSelected(event.currentTarget.value)}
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
    </web-ui-multi-select>
  )
}
```

## API

### Properties / Attributes

| Property           | Attribute         | Type                                | Default          | Description                                                                                                                                                       |
| ------------------ | ----------------- | ----------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`            | — (property only) | `string[]`                          | `[]`             | Selected option values in insertion order. Getter returns a shallow copy; setter deduplicates and ignores non-arrays.                                             |
| `placeholder`      | `placeholder`     | `string`                            | `''`             | Placeholder text when no option is selected.                                                                                                                      |
| `disabled`         | `disabled`        | `boolean`                           | `false`          | Disables the control.                                                                                                                                             |
| `required`         | `required`        | `boolean`                           | `false`          | Requires at least one selected value for form validation.                                                                                                         |
| `clearable`        | `clearable`       | `boolean`                           | `false`          | Shows a clear button to empty `value`.                                                                                                                            |
| `full`             | `full`            | `boolean`                           | `false`          | Expands control width to `100%`.                                                                                                                                  |
| `variant`          | `variant`         | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`        | Visual surface variant.                                                                                                                                           |
| `maxTags`          | `max-tags`        | `number \| undefined`               | `undefined`      | Optional hard cap on visible tokens before folding into `+N`.                                                                                                     |
| `portal`           | `portal`          | `boolean`                           | `false`          | Renders the dropdown overlay in a portal (`+N` popover always uses portal to avoid single-line clipping).                                                         |
| `placement`        | `placement`       | `Placement`                         | `'bottom-start'` | Floating panel placement.                                                                                                                                         |
| `noScrollLock`     | `no-scroll-lock`  | `boolean`                           | `false`          | Disables page scroll locking while open.                                                                                                                          |
| `overlayContainer` | —                 | `OverlayContainer`                  | `undefined`      | Custom portal mount container (element or resolver function).                                                                                                     |
| `trigger`          | `trigger`         | `string`                            | `'click'`        | Overlay trigger gestures (`click`, `hover`, `focus`, `none`).                                                                                                     |
| `name`             | `name`            | `string`                            | `''`             | Form field name; appends one `FormData` entry per selected value.                                                                                                 |
| `open`             | `open`            | `boolean`                           | `false`          | Declarative open state (does not emit `open-change`).                                                                                                             |
| `ariaLabel`        | `aria-label`      | `string \| null`                    | `null`           | Accessible name forwarded to the `role="combobox"` trigger.                                                                                                       |
| `ariaLabelledby`   | `aria-labelledby` | `string \| undefined`               | `undefined`      | Accessible labelledby ID reference(s).                                                                                                                            |
| `ariaLabels`       | —                 | `TokenSelectionAriaLabels`          | `undefined`      | Overrides built-in accessible labels (`clear`, `removeToken`, `tokenFocused`, `tokenAdded`, `tokenRemoved`, `tokensCleared`, `overflowTokens`, `selectedTokens`). |

### Events

| Event         | Detail              | Description                                                                                             |
| ------------- | ------------------- | ------------------------------------------------------------------------------------------------------- |
| `input`       | —                   | Fired when `value` changes via user interaction.                                                        |
| `change`      | —                   | Fired when `value` changes via user interaction.                                                        |
| `open-change` | `{ open: boolean }` | Fired when dropdown open state changes via user interaction or imperative `show()`/`hide()`/`toggle()`. |

### Methods

| Method   | Signature                                   | Description                       |
| -------- | ------------------------------------------- | --------------------------------- |
| `show`   | `(options?: { instant?: boolean }) => void` | Imperatively opens the dropdown.  |
| `hide`   | `(options?: { instant?: boolean }) => void` | Imperatively closes the dropdown. |
| `toggle` | `(options?: { instant?: boolean }) => void` | Toggles the dropdown open state.  |

### CSS Custom Properties

| Name                            | Description                                          | Default                           |
| ------------------------------- | ---------------------------------------------------- | --------------------------------- |
| `--wui-input-width`             | Control width (overridden by `full`)                 | `240px`                           |
| `--wui-multi-select-max-width`  | Maximum dropdown width                               | `500px`                           |
| `--wui-multi-select-max-height` | Maximum height of the scrolling dropdown area        | `280px`                           |
| `--wui-overlay-min-width`       | Minimum dropdown width                               | `200px`                           |
| `--wui-multi-select-bg`         | Control background color                             | Depends on variant                |
| `--wui-multi-select-bg-hover`   | Control hover background                             | Depends on variant                |
| `--wui-multi-select-bg-active`  | Control pressed/open background                      | Depends on variant                |
| `--wui-token-height`            | Selected token and `+N` capsule height               | `24px`                            |
| `--wui-token-font-size`         | Selected token and `+N` font size                    | `12px`                            |
| `--wui-token-gap`               | Gap between selected tokens                          | `var(--wui-space-1, 4px)`         |
| `--wui-token-bg`                | Resting token and `+N` capsule background            | `7%` of `--wui-color-text`        |
| `--wui-token-color`             | Resting token text color                             | `var(--wui-color-text)`           |
| `--wui-token-highlight-bg`      | Pending-delete / highlighted token background        | `16%` of `--wui-color-accent`     |
| `--wui-token-highlight-color`   | Pending-delete / highlighted token text & icon color | `var(--wui-color-accent)`         |
| `--wui-token-overflow-color`    | `+N` overflow badge text color                       | `var(--wui-color-text-secondary)` |
| `--wui-token-popover-max-width` | Maximum width of the `+N` capsule popover list       | `min(85vw, 320px)`                |
