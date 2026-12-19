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
      <web-ui-multi-select aria-label="Disabled example" placeholder="Disabled" disabled>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-multi-select>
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
    <web-ui-multi-select aria-label="Disabled example" placeholder="Disabled" disabled>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-multi-select>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const frameworks = ref<string[]>(['vue', 'react'])
</script>
```

### Prefix Icons & Overflow Folding

Automatically reuses `<web-ui-option>`'s `slot="prefix"` icon inside selected tokens (supports `<web-ui-icon>` and inline `<svg>` inheriting `currentColor`; external scoped/Tailwind classes do not pierce Shadow DOM, and mutating `.icon` in-place on an existing `<web-ui-icon>` does not trigger `slotchange`). Overflow tokens collapse into a `+N` badge with a built-in popover (`trigger="hover,click"`, also keyboard-openable via `Enter` / `Space` / `ArrowDown` when focused) rendering all selected items as interactive capsule tokens.

```tsx
import { lucideCode, lucidePalette, lucideUser } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [selected, setSelected] = useState<string[]>(['juan', 'design', 'eng'])

  return (
    <web-ui-multi-select
      aria-label="Assignees"
      className="[--wui-input-width:260px]"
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

```vue
<template>
  <web-ui-multi-select
    aria-label="Assignees"
    class="[--wui-input-width:260px]"
    :value="selected"
    :max-tags="2"
    clearable
    @change="selected = $event.currentTarget.value"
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
  </web-ui-multi-select>
</template>

<script setup lang="ts">
import { lucideCode, lucidePalette, lucideUser } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const selected = ref<string[]>(['juan', 'design', 'eng'])
</script>
```

### Surface Variants

Supports `glass` (default), `secondary`, and `ghost` surface variants to match other form controls.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [glassVal, setGlassVal] = useState<string[]>(['vue'])
  const [secondaryVal, setSecondaryVal] = useState<string[]>(['react'])
  const [ghostVal, setGhostVal] = useState<string[]>(['lit'])

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-multi-select
        aria-label="Glass variant"
        value={glassVal}
        onChange={event => setGlassVal(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="lit" label="Lit"></web-ui-option>
      </web-ui-multi-select>
      <web-ui-multi-select
        aria-label="Secondary variant"
        variant="secondary"
        value={secondaryVal}
        onChange={event => setSecondaryVal(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="lit" label="Lit"></web-ui-option>
      </web-ui-multi-select>
      <web-ui-multi-select
        aria-label="Ghost variant"
        variant="ghost"
        value={ghostVal}
        onChange={event => setGhostVal(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="lit" label="Lit"></web-ui-option>
      </web-ui-multi-select>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-multi-select aria-label="Glass variant" :value="glassVal" @change="glassVal = $event.currentTarget.value">
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="lit" label="Lit"></web-ui-option>
    </web-ui-multi-select>
    <web-ui-multi-select
      aria-label="Secondary variant"
      variant="secondary"
      :value="secondaryVal"
      @change="secondaryVal = $event.currentTarget.value"
    >
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="lit" label="Lit"></web-ui-option>
    </web-ui-multi-select>
    <web-ui-multi-select
      aria-label="Ghost variant"
      variant="ghost"
      :value="ghostVal"
      @change="ghostVal = $event.currentTarget.value"
    >
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="lit" label="Lit"></web-ui-option>
    </web-ui-multi-select>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const glassVal = ref<string[]>(['vue'])
const secondaryVal = ref<string[]>(['react'])
const ghostVal = ref<string[]>(['lit'])
</script>
```

### Custom Token Styles

Override `--wui-token-*` CSS custom properties on the host; the values are automatically forwarded into the portaled `+N` overflow popover.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [tags, setTags] = useState<string[]>(['design', 'frontend', 'a11y'])

  return (
    <web-ui-multi-select
      aria-label="Custom styled tags"
      className="[--wui-input-width:260px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
      value={tags}
      max-tags={2}
      clearable
      onChange={event => setTags(event.currentTarget.value)}
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
    </web-ui-multi-select>
  )
}
```

```vue
<template>
  <web-ui-multi-select
    aria-label="Custom styled tags"
    class="[--wui-input-width:260px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
    :value="tags"
    :max-tags="2"
    clearable
    @change="tags = $event.currentTarget.value"
  >
    <web-ui-option value="design" label="Design"></web-ui-option>
    <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
  </web-ui-multi-select>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const tags = ref<string[]>(['design', 'frontend', 'a11y'])
</script>
```

## API

### Properties / Attributes

| Property           | Attribute         | Type                                | Default          | Description                                                                                                                                                    |
| ------------------ | ----------------- | ----------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`            | — (property only) | `string[]`                          | `[]`             | Selected option values in insertion order. Getter returns a shallow copy; setter deduplicates and ignores non-arrays.                                          |
| `placeholder`      | `placeholder`     | `string`                            | `''`             | Placeholder text when no option is selected.                                                                                                                   |
| `disabled`         | `disabled`        | `boolean`                           | `false`          | Disables the control.                                                                                                                                          |
| `required`         | `required`        | `boolean`                           | `false`          | Requires at least one selected value for form validation.                                                                                                      |
| `clearable`        | `clearable`       | `boolean`                           | `false`          | Shows a clear button to empty `value`.                                                                                                                         |
| `full`             | `full`            | `boolean`                           | `false`          | Expands control width to `100%`.                                                                                                                               |
| `variant`          | `variant`         | `'glass' \| 'secondary' \| 'ghost'` | `'glass'`        | Visual surface variant.                                                                                                                                        |
| `maxTags`          | `max-tags`        | `number \| undefined`               | `undefined`      | Optional hard cap on visible tokens before folding into `+N`.                                                                                                  |
| `portal`           | `portal`          | `boolean`                           | `false`          | Renders the dropdown overlay in a portal (`+N` popover always uses portal to avoid single-line clipping).                                                      |
| `placement`        | `placement`       | `Placement`                         | `'bottom-start'` | Floating panel placement.                                                                                                                                      |
| `noScrollLock`     | `no-scroll-lock`  | `boolean`                           | `false`          | Disables page scroll locking while open.                                                                                                                       |
| `overlayContainer` | —                 | `OverlayContainer`                  | `undefined`      | Custom portal mount container (element or resolver function).                                                                                                  |
| `trigger`          | `trigger`         | `string`                            | `'click'`        | Overlay trigger gestures (`click`, `hover`, `focus`, `none`).                                                                                                  |
| `name`             | `name`            | `string`                            | `''`             | Form field name; submits one `FormData` entry per selected value.                                                                                              |
| `showDelay`        | `show-delay`      | `number`                            | `200`            | Hover/focus open delay in milliseconds (`0`–`5000`).                                                                                                           |
| `hideDelay`        | `hide-delay`      | `number`                            | `100`            | Hover/focus close delay in milliseconds (`0`–`5000`).                                                                                                          |
| `open`             | `open`            | `boolean`                           | `false`          | Declarative open state (does not emit `open-change`).                                                                                                          |
| `isOpen`           | — (read-only)     | `boolean`                           | `false`          | Current open state of the dropdown overlay.                                                                                                                    |
| `ariaLabel`        | `aria-label`      | `string \| null`                    | `null`           | Accessible label forwarded to the `role="combobox"` trigger.                                                                                                   |
| `ariaLabelledby`   | `aria-labelledby` | `string \| undefined`               | `undefined`      | Accessible `aria-labelledby` reference.                                                                                                                        |
| `ariaLabels`       | —                 | `TokenSelectionAriaLabels`          | `undefined`      | Overrides built-in English labels (`clear`, `removeToken`, `tokenFocused`, `tokenAdded`, `tokenRemoved`, `tokensCleared`, `overflowTokens`, `selectedTokens`). |

### Events

| Event         | React 19 prop   | Detail              | Description                                                                   |
| ------------- | --------------- | ------------------- | ----------------------------------------------------------------------------- |
| `input`       | `onInput`       | —                   | Fired when user interaction changes `value`.                                  |
| `change`      | `onChange`      | —                   | Fired when user interaction changes `value`.                                  |
| `open-change` | `onopen-change` | `{ open: boolean }` | Fired when user interaction or `show()`/`hide()`/`toggle()` changes openness. |

### Methods

| Method   | Signature                                   | Description                                            |
| -------- | ------------------------------------------- | ------------------------------------------------------ |
| `show`   | `(options?: { instant?: boolean }) => void` | Imperatively opens the dropdown.                       |
| `hide`   | `(options?: { instant?: boolean }) => void` | Imperatively closes the dropdown.                      |
| `toggle` | `(options?: { instant?: boolean }) => void` | Toggles dropdown visibility.                           |
| `focus`  | `(options?: FocusOptions) => void`          | Moves focus to the internal `role="combobox"` trigger. |
| `blur`   | `() => void`                                | Blurs the internal trigger.                            |

### Slots

| Name      | Description                                                                          |
| --------- | ------------------------------------------------------------------------------------ |
| `default` | Option items (`<web-ui-option>`), optionally with `prefix` icons mirrored on tokens. |

### CSS Custom Properties

| Name                            | Description                                        | Default                           |
| ------------------------------- | -------------------------------------------------- | --------------------------------- |
| `--wui-input-width`             | Control width (`100%` when `full` is set)          | `200px`                           |
| `--wui-multi-select-max-width`  | Dropdown maximum width                             | `500px`                           |
| `--wui-multi-select-max-height` | Dropdown scroll area maximum height                | `280px`                           |
| `--wui-overlay-min-width`       | Dropdown minimum width                             | `200px`                           |
| `--wui-multi-select-bg`         | Trigger background override                        | Variant default                   |
| `--wui-multi-select-bg-hover`   | Trigger hover background override                  | Variant default                   |
| `--wui-multi-select-bg-active`  | Trigger active/open background override            | Variant default                   |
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

### Behavior

- **Keyboard navigation**: Use `ArrowDown` / `ArrowUp` (and `Home` / `End` or typeahead) to move across options and `Enter` / `Space` to toggle selection while keeping the dropdown open. Use `ArrowLeft` / `ArrowRight` to move the token cursor across visible inline tokens.
- **Two-step deletion & Escape**: Pressing `Backspace` once highlights the last inline token as pending-delete; pressing `Backspace` again (or `Delete` on a highlighted token) removes it. Pressing `Escape` while a token is highlighted clears only the pending-delete highlight and stops propagation so outer dialogs or drawers stay open.
- **`+N` overflow popover**: Focus the `+N` button with `Tab` (or click/hover it) and press `Enter`, `Space`, or `ArrowDown` to open a portal popover listing all selected tokens with roving keyboard navigation and removal.
- **Form reset**: `form.reset()` clears `value` back to `[]` and resets internal validity.

## FAQ

### Why is `value` property-only instead of an HTML attribute?

`value` is a `string[]` array. Passing arrays through HTML attributes requires ad-hoc serialization, so set `el.value = [...]` in JS/TS, `value={...}` in React 19, or `:value="..."` in Vue.

### Why didn't changing a CSS variable update an already-open portal dropdown?

When `portal` is enabled, the overlay panel copies relevant CSS custom properties from the host element when opened. Re-open the dropdown after changing host variables to pick up new values.
