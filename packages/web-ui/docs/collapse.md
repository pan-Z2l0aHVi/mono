# Collapse

English | [简体中文](./collapse.CN.md)

Packs a trigger in the default slot and collapsible content in the `content` slot into a single animated panel.

## Samples

### Basic

Bind `open` and write back `detail.open` from `open-change` to keep page state synchronized with the panel.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <web-ui-collapse open={open} onopen-change={event => setOpen(event.detail.open)}>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Show details</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            <p className="m-0">The content slot accepts any node: text, forms, images, even another collapse.</p>
          </div>
        </div>
      </web-ui-collapse>
      <output className="text-sm text-(--wui-color-text-secondary)">open after write-back: {String(open)}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <web-ui-collapse :open="open" @open-change="open = $event.detail.open">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Show details</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          <p class="m-0">The content slot accepts any node: text, forms, images, even another collapse.</p>
        </div>
      </div>
    </web-ui-collapse>
    <output class="text-sm text-(--wui-color-text-secondary)">open after write-back: {{ open }}</output>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const open = ref(false)
</script>
```

### Without binding open

Omit `open-change` to let the panel toggle itself, or pass a static `open` attribute to start expanded without an enter animation.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'
export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <web-ui-collapse>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Collapsed initially</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            <p className="m-0">No open binding: on a trigger click the component writes the property itself.</p>
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse open>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Expanded initially</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            <p className="m-0">
              It carries open at mount and lands directly in the expanded state; only the next click plays the exit
              animation.
            </p>
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <web-ui-collapse>
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Collapsed initially</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          <p class="m-0">No open binding: on a trigger click the component writes the property itself.</p>
        </div>
      </div>
    </web-ui-collapse>

    <web-ui-collapse :open="true">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Expanded initially</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          <p class="m-0">
            It carries open at mount and lands directly in the expanded state; only the next click plays the exit
            animation.
          </p>
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
</script>
```

### Trigger types

Place an interactive element such as `<button>` or `<web-ui-button>` in the default slot for keyboard activation and `aria-expanded` syncing.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <web-ui-collapse>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Native button</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">Enter / Space and focus are provided by this native button itself.</div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse>
        <web-ui-button variant="secondary" full>
          web-ui-button
        </web-ui-button>
        <div slot="content">
          <div className="p-3 text-sm">
            A custom element also works as a trigger; the expanded state is synced to its inner native button for
            assistive technology to read.
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse>
        <web-ui-button variant="secondary" full>
          <web-ui-icon slot="prefix" icon={lucideChevronDown} size={14}></web-ui-icon>Trigger with a prefix icon
        </web-ui-button>
        <div slot="content">
          <div className="p-3 text-sm">
            The first assigned thing is still that button; the expanded state is synced to its inner native button.
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse>
        Plain-text trigger
        <div slot="content">
          <div className="p-3 text-sm">
            The wrong way: clickable with a mouse, but not focusable and with no keyboard activation.
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <web-ui-collapse>
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Native button</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">Enter / Space and focus are provided by this native button itself.</div>
      </div>
    </web-ui-collapse>

    <web-ui-collapse>
      <web-ui-button variant="secondary" full>web-ui-button</web-ui-button>
      <div slot="content">
        <div class="p-3 text-sm">
          A custom element also works as a trigger; the expanded state is synced to its inner native button for
          assistive technology to read.
        </div>
      </div>
    </web-ui-collapse>

    <web-ui-collapse>
      <web-ui-button variant="secondary" full>
        <web-ui-icon slot="prefix" :icon="lucideChevronDown" :size="14"></web-ui-icon>
        Trigger with a prefix icon
      </web-ui-button>
      <div slot="content">
        <div class="p-3 text-sm">
          The first assigned thing is still that button; the expanded state is synced to its inner native button.
        </div>
      </div>
    </web-ui-collapse>

    <web-ui-collapse>
      Plain-text trigger
      <div slot="content">
        <div class="p-3 text-sm">
          The wrong way: clickable with a mouse, but not focusable and with no keyboard activation.
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
</script>
```

### Disabled

Set `disabled` to block trigger toggles and propagate `disabled` to the trigger element without closing already-expanded content.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [disabled, setDisabled] = useState(true)

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <web-ui-checkbox checked={disabled} onChange={event => setDisabled(event.currentTarget.checked)}>
        Disable the trigger of the first one
      </web-ui-checkbox>

      <web-ui-collapse disabled={disabled}>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Disabled with the checkbox</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            Uncheck to expand; once checked it does not react to clicks, but the content of this one was not expanded to
            begin with.
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse open disabled>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Expanded and disabled</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            Disabling does not collapse expanded content: this one stays visible and trigger clicks have no effect.
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <web-ui-checkbox :checked="disabled" @change="disabled = $event.target.checked">
      Disable the trigger of the first one
    </web-ui-checkbox>

    <web-ui-collapse :disabled="disabled">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Disabled with the checkbox</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          Uncheck to expand; once checked it does not react to clicks, but the content of this one was not expanded to
          begin with.
        </div>
      </div>
    </web-ui-collapse>

    <web-ui-collapse :open="true" disabled>
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Expanded and disabled</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          Disabling does not collapse expanded content: this one stays visible and trigger clicks have no effect.
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const disabled = ref(true)
</script>
```

### Events and methods

Call `show()`, `close()`, or `toggle()` to animate the panel programmatically without dispatching `open-change`.

```tsx
import type { WebUiCollapse } from '@greypan/web-ui'
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useRef, useState } from 'react'

export default function Demo() {
  const panel = useRef<WebUiCollapse>(null)
  const [count, setCount] = useState(0)
  const [last, setLast] = useState('Nothing dispatched yet')

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <web-ui-button variant="secondary" onClick={() => panel.current?.show()}>
          show()
        </web-ui-button>
        <web-ui-button variant="secondary" onClick={() => panel.current?.close()}>
          close()
        </web-ui-button>
        <web-ui-button variant="secondary" onClick={() => panel.current?.toggle()}>
          toggle()
        </web-ui-button>
      </div>

      <web-ui-collapse
        ref={panel}
        onopen-change={event => {
          setCount(current => current + 1)
          setLast(event.detail.open ? 'true' : 'false')
        }}
      >
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Click the trigger to toggle</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            The three buttons above open and close the panel without incrementing the count.
          </div>
        </div>
      </web-ui-collapse>

      <output className="text-sm text-(--wui-color-text-secondary)">
        open-change: {count} times · last detail.open = {last}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <web-ui-button variant="secondary" @click="panel?.show()">show()</web-ui-button>
      <web-ui-button variant="secondary" @click="panel?.close()">close()</web-ui-button>
      <web-ui-button variant="secondary" @click="panel?.toggle()">toggle()</web-ui-button>
    </div>

    <web-ui-collapse ref="panel" @open-change="onOpenChange">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Click the trigger to toggle</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">The three buttons above open and close the panel without incrementing the count.</div>
      </div>
    </web-ui-collapse>

    <output class="text-sm text-(--wui-color-text-secondary)">
      open-change: {{ count }} times · last detail.open = {{ last }}
    </output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiCollapse, WebUiEvent } from '@greypan/web-ui'
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref, useTemplateRef } from 'vue'

const panel = useTemplateRef<WebUiCollapse>('panel')
const count = ref(0)
const last = ref('Nothing dispatched yet')

function onOpenChange(event: WebUiEvent<WebUiCollapse, 'open-change'>) {
  count.value += 1
  last.value = event.detail.open ? 'true' : 'false'
}
</script>
```

### Closed state and scroll position

Add `keep-mounted` to keep closed content mounted (non-interactive) so its internal scroll position and dimensions are preserved.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'
export default function Demo() {
  const rows = Array.from({ length: 20 }, (_, index) => `List item ${index + 1}`)

  return (
    <div className="flex w-full flex-col items-start gap-4 sm:flex-row">
      <web-ui-collapse className="w-full sm:max-w-xs">
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Default closed state</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="max-h-32 overflow-y-auto p-3 text-sm">
            {rows.map(row => (
              <p key={row} className="m-0">
                {row}
              </p>
            ))}
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse keepMounted className="w-full sm:max-w-xs">
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>keep-mounted closed state</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="max-h-32 overflow-y-auto p-3 text-sm">
            {rows.map(row => (
              <p key={row} className="m-0">
                {row}
              </p>
            ))}
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col items-start gap-4 sm:flex-row">
    <web-ui-collapse class="w-full sm:max-w-xs">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Default closed state</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="max-h-32 overflow-y-auto p-3 text-sm">
          <p v-for="row in rows" :key="row" class="m-0">{{ row }}</p>
        </div>
      </div>
    </web-ui-collapse>

    <web-ui-collapse keep-mounted class="w-full sm:max-w-xs">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>keep-mounted closed state</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="max-h-32 overflow-y-auto p-3 text-sm">
          <p v-for="row in rows" :key="row" class="m-0">{{ row }}</p>
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
const rows = Array.from({ length: 20 }, (_, index) => `List item ${index + 1}`)
</script>
```

### Peek preview

Set `peek` to a CSS length so the closed panel exposes a non-interactive preview strip instead of collapsing to zero.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'
export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <web-ui-collapse peek="80px">
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>peek 80px (content is longer)</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            {Array.from({ length: 8 }, (_, index) => (
              <p key={index} className="m-0">
                Paragraph {index + 1}: when closed only the first 80px shows, and that strip is not clickable either.
              </p>
            ))}
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse peek="200px">
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>peek 200px (content is shorter)</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            Content is under 200px: the collapsed height takes the actual height of the content and is not stretched to
            200px.
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-4">
    <web-ui-collapse peek="80px">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>peek 80px (content is longer)</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          <p v-for="row in longRows" :key="row" class="m-0">{{ row }}</p>
        </div>
      </div>
    </web-ui-collapse>

    <web-ui-collapse peek="200px">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>peek 200px (content is shorter)</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          Content is under 200px: the collapsed height takes the actual height of the content and is not stretched to
          200px.
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
const longRows = Array.from(
  { length: 8 },
  (_, index) => `Paragraph ${index + 1}: when closed only the first 80px shows, and that strip is not clickable either.`
)
</script>
```

### Edge fade

Adjust `--wui-collapse-peek-edge-ratio` to control how much of the `peek` strip fades and blurs into the background.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'
export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <web-ui-collapse peek="200px">
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>peek 200px · default ratio 0.4</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            {Array.from({ length: 6 }, (_, index) => (
              <p key={index} className="m-0">
                Paragraph {index + 1}: the last 80px (200px × 0.4) is the fade and blur area.
              </p>
            ))}
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse peek="200px" className="[--wui-collapse-peek-edge-ratio:0.7]">
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>peek 200px · ratio 0.7, clamped by the cap</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            {Array.from({ length: 6 }, (_, index) => (
              <p key={index} className="m-0">
                Paragraph {index + 1}: 200px × 0.7 = 140px, but it is drawn at the 112px cap.
              </p>
            ))}
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-4">
    <web-ui-collapse peek="200px">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>peek 200px · default ratio 0.4</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          <p v-for="row in derivedRows" :key="row" class="m-0">{{ row }}</p>
        </div>
      </div>
    </web-ui-collapse>

    <web-ui-collapse peek="200px" class="[--wui-collapse-peek-edge-ratio:0.7]">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>peek 200px · ratio 0.7, clamped by the cap</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          <p v-for="row in cappedRows" :key="row" class="m-0">{{ row }}</p>
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
const derivedRows = Array.from(
  { length: 6 },
  (_, index) => `Paragraph ${index + 1}: the last 80px (200px × 0.4) is the fade and blur area.`
)
const cappedRows = Array.from(
  { length: 6 },
  (_, index) => `Paragraph ${index + 1}: 200px × 0.7 = 140px, but it is drawn at the 112px cap.`
)
</script>
```

### CSS variables

Customize the fade length, color, and blur radius with `--wui-collapse-peek-edge`, `--wui-collapse-peek-edge-color`, and `--wui-collapse-peek-edge-blur`.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'
import type { CSSProperties } from 'react'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <web-ui-collapse
        peek="160px"
        style={
          {
            '--wui-collapse-peek-edge': '28px',
            '--wui-collapse-peek-edge-blur': '10px'
          } as CSSProperties
        }
      >
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Explicit length 28px · blur 10px</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            {Array.from({ length: 5 }, (_, index) => (
              <p key={index} className="m-0">
                Paragraph {index + 1}: the token sets the fade length to 28px and the blur radius to 10px.
              </p>
            ))}
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse
        peek="160px"
        style={{ '--wui-collapse-peek-edge-color': 'var(--wui-color-border)' } as CSSProperties}
      >
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Edge color from the shared border color</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            {Array.from({ length: 5 }, (_, index) => (
              <p key={index} className="m-0">
                Paragraph {index + 1}: the clipping edge uses the border color as its base, and the band fades from the
                edge inwards.
              </p>
            ))}
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-4">
    <web-ui-collapse
      peek="160px"
      :style="{
        '--wui-collapse-peek-edge': '28px',
        '--wui-collapse-peek-edge-blur': '10px'
      }"
    >
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Explicit length 28px · blur 10px</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          <p v-for="row in blurRows" :key="row" class="m-0">{{ row }}</p>
        </div>
      </div>
    </web-ui-collapse>

    <web-ui-collapse peek="160px" :style="{ '--wui-collapse-peek-edge-color': 'var(--wui-color-border)' }">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Edge color from the shared border color</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          <p v-for="row in edgeColorRows" :key="row" class="m-0">{{ row }}</p>
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
const blurRows = Array.from(
  { length: 5 },
  (_, index) => `Paragraph ${index + 1}: the token sets the fade length to 28px and the blur radius to 10px.`
)
const edgeColorRows = Array.from(
  { length: 5 },
  (_, index) =>
    `Paragraph ${index + 1}: the clipping edge uses the border color as its base, and the area fades from the edge inwards.`
)
</script>
```

### Horizontal

Add `horizontal` to animate along the width axis instead of height (pair with `flex` on the host for single-row layout).

```tsx
import { radixIconsPanelLeftMinimized } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col items-start gap-4">
      <web-ui-collapse horizontal className="flex max-w-full items-center gap-2">
        <button
          type="button"
          className="inline-flex flex-none cursor-pointer items-center gap-2 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-2.5 text-sm font-medium text-(--wui-color-text) transition-colors hover:bg-(--wui-color-surface-control)"
        >
          <web-ui-icon icon={radixIconsPanelLeftMinimized} size={14}></web-ui-icon>
          Expand sidebar
        </button>
        <div slot="content" className="min-w-0">
          <div className="w-64 whitespace-nowrap p-3 text-sm">
            The content area expands along the width, and the trigger stays on the same row.
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse horizontal peek="120px" className="flex max-w-full items-center gap-2">
        <button
          type="button"
          className="inline-flex flex-none cursor-pointer items-center gap-2 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-2.5 text-sm font-medium text-(--wui-color-text) transition-colors hover:bg-(--wui-color-surface-control)"
        >
          Horizontal peek
        </button>
        <div slot="content" className="min-w-0">
          <div className="w-64 whitespace-nowrap p-3 text-sm">
            When closed it exposes 120px of width, with the fade on the right edge.
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col items-start gap-4">
    <web-ui-collapse horizontal class="flex max-w-full items-center gap-2">
      <button
        type="button"
        class="inline-flex flex-none cursor-pointer items-center gap-2 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-2.5 text-sm font-medium text-(--wui-color-text) transition-colors hover:bg-(--wui-color-surface-control)"
      >
        <web-ui-icon :icon="radixIconsPanelLeftMinimized" :size="14"></web-ui-icon>
        Expand sidebar
      </button>
      <div slot="content" class="min-w-0">
        <div class="w-64 whitespace-nowrap p-3 text-sm">
          The content area expands along the width, and the trigger stays on the same row.
        </div>
      </div>
    </web-ui-collapse>

    <web-ui-collapse horizontal peek="120px" class="flex max-w-full items-center gap-2">
      <button
        type="button"
        class="inline-flex flex-none cursor-pointer items-center gap-2 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-2.5 text-sm font-medium text-(--wui-color-text) transition-colors hover:bg-(--wui-color-surface-control)"
      >
        Horizontal peek
      </button>
      <div slot="content" class="min-w-0">
        <div class="w-64 whitespace-nowrap p-3 text-sm">
          When closed it exposes 120px of width, with the fade on the right edge.
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>

<script setup lang="ts">
import { radixIconsPanelLeftMinimized } from '@greypan/web-ui/icons'
</script>
```

### Nested

Place a child `<web-ui-collapse>` inside `slot="content"` and check `event.target === event.currentTarget` on outer `open-change` handlers.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [outer, setOuter] = useState(false)
  const [inner, setInner] = useState(false)

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <web-ui-collapse
        open={outer}
        onopen-change={event => {
          // The inner open-change bubbles through the outer host: only accept the one dispatched to this element.
          if (event.target === event.currentTarget) setOuter(event.detail.open)
        }}
      >
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Outer collapse</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3">
            <p className="m-0 mb-2 text-sm">Outer content, with another one nested inside.</p>
            <web-ui-collapse open={inner} onopen-change={event => setInner(event.detail.open)}>
              <button
                type="button"
                className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>Inner collapse</span>
                <web-ui-icon
                  icon={lucideChevronDown}
                  size={16}
                  className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
                ></web-ui-icon>
              </button>
              <div slot="content">
                <div className="p-3 text-sm">
                  Expanding the inner one makes the outer one taller; each level holds its own open.
                </div>
              </div>
            </web-ui-collapse>
          </div>
        </div>
      </web-ui-collapse>

      <output className="text-sm text-(--wui-color-text-secondary)">
        outer {String(outer)} · inner {String(inner)}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <web-ui-collapse :open="outer" @open-change="onOuterChange">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Outer collapse</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3">
          <p class="m-0 mb-2 text-sm">Outer content, with another one nested inside.</p>
          <web-ui-collapse :open="inner" @open-change="inner = $event.detail.open">
            <button
              type="button"
              class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>Inner collapse</span>
              <web-ui-icon
                :icon="lucideChevronDown"
                :size="16"
                class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
              ></web-ui-icon>
            </button>
            <div slot="content">
              <div class="p-3 text-sm">
                Expanding the inner one makes the outer one taller; each level holds its own open.
              </div>
            </div>
          </web-ui-collapse>
        </div>
      </div>
    </web-ui-collapse>

    <output class="text-sm text-(--wui-color-text-secondary)">outer {{ outer }} · inner {{ inner }}</output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiCollapse, WebUiEvent } from '@greypan/web-ui'
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const outer = ref(false)
const inner = ref(false)

function onOuterChange(event: WebUiEvent<WebUiCollapse, 'open-change'>) {
  // The inner open-change bubbles through the outer host: only accept the one dispatched to this element.
  if (event.target === event.currentTarget) outer.value = event.detail.open
}
</script>
```

### Multiple instances

Coordinate multiple independent panels from page state when you need accordion-style single-open exclusivity.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useState } from 'react'

const sections = [
  { title: 'Shipping', body: 'Orders placed before 18:00 on a business day ship the same day.' },
  { title: 'Returns', body: 'Returns and exchanges can be requested within 7 days of delivery.' },
  { title: 'Invoices', body: 'Select an invoice at checkout; the e-invoice is issued within 3 business days.' }
]

export default function Demo() {
  const [open, setOpen] = useState(['Shipping'])
  const [exclusive, setExclusive] = useState(true)

  function setAt(title: string, value: boolean) {
    setOpen(current => {
      if (!value) return current.filter(item => item !== title)
      return exclusive ? [title] : [...current, title]
    })
  }

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <web-ui-checkbox checked={exclusive} onChange={event => setExclusive(event.currentTarget.checked)}>
        Only one at a time
      </web-ui-checkbox>

      {sections.map(item => (
        <web-ui-collapse
          key={item.title}
          open={open.includes(item.title)}
          onopen-change={event => setAt(item.title, event.detail.open)}
        >
          <button
            type="button"
            className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span>{item.title}</span>
            <web-ui-icon
              icon={lucideChevronDown}
              size={16}
              className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
            ></web-ui-icon>
          </button>
          <div slot="content">
            <div className="p-3 text-sm">{item.body}</div>
          </div>
        </web-ui-collapse>
      ))}

      <output className="text-sm text-(--wui-color-text-secondary)">expanded: {open.join(', ') || 'none'}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <web-ui-checkbox :checked="exclusive" @change="exclusive = $event.target.checked"
      >Only one at a time</web-ui-checkbox
    >

    <web-ui-collapse
      v-for="item in sections"
      :key="item.title"
      :open="open.includes(item.title)"
      @open-change="setAt(item.title, $event.detail.open)"
    >
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>{{ item.title }}</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">{{ item.body }}</div>
      </div>
    </web-ui-collapse>

    <output class="text-sm text-(--wui-color-text-secondary)">expanded: {{ open.join(', ') || 'none' }}</output>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const sections = [
  { title: 'Shipping', body: 'Orders placed before 18:00 on a business day ship the same day.' },
  { title: 'Returns', body: 'Returns and exchanges can be requested within 7 days of delivery.' },
  { title: 'Invoices', body: 'Select an invoice at checkout; the e-invoice is issued within 3 business days.' }
]

const open = ref(['Shipping'])
const exclusive = ref(true)

function setAt(title: string, value: boolean) {
  if (!value) {
    open.value = open.value.filter(item => item !== title)
    return
  }
  open.value = exclusive.value ? [title] : [...open.value, title]
}
</script>
```

### Content height changes

While expanded, the panel automatically grows or shrinks whenever its slotted content changes height.

```tsx
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(true)
  const [rows, setRows] = useState(['Row 1'])

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <web-ui-button
          variant="secondary"
          onClick={() => setRows(current => [...current, `Row ${current.length + 1}`])}
        >
          Add a row
        </web-ui-button>
        <web-ui-button
          variant="secondary"
          disabled={rows.length === 1}
          onClick={() => setRows(current => current.slice(0, -1))}
        >
          Remove a row
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">rows: {rows.length}</output>
      </div>

      <web-ui-collapse open={open} onopen-change={event => setOpen(event.detail.open)}>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Change content while expanded</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            {rows.map(row => (
              <p key={row} className="m-0">
                {row}
              </p>
            ))}
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <web-ui-button variant="secondary" @click="addRow">Add a row</web-ui-button>
      <web-ui-button variant="secondary" :disabled="rows.length === 1" @click="removeRow">Remove a row</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">rows: {{ rows.length }}</output>
    </div>

    <web-ui-collapse :open="open" @open-change="open = $event.detail.open">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Change content while expanded</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          <p v-for="row in rows" :key="row" class="m-0">{{ row }}</p>
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const open = ref(true)
const rows = ref(['Row 1'])

function addRow() {
  rows.value = [...rows.value, `Row ${rows.value.length + 1}`]
}

function removeRow() {
  if (rows.value.length > 1) rows.value = rows.value.slice(0, -1)
}
</script>
```

## API

### Props

| Name           | Description                                                                                                                                                                                                | Type             | Default |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------- |
| `open`         | Expanded state, the single source of truth. On a trigger click the component writes it to the new value itself, then dispatches `open-change`; a static value in the template only sets the initial state. | `boolean`        | `false` |
| `disabled`     | Disables triggering: clicks are ignored and `disabled` is added to the trigger element; already-expanded content stays as it is.                                                                           | `boolean`        | `false` |
| `horizontal`   | Horizontal direction: expands along the width instead of the default height.                                                                                                                               | `boolean`        | `false` |
| `keep-mounted` | Keeps the content mounted but non-interactive when closed, preserving scroll position and size.                                                                                                            | `boolean`        | `false` |
| `peek`         | Size exposed when closed (a CSS length such as `120px` or `6rem`). When set, behaves like `keep-mounted`.                                                                                                  | `string \| null` | `null`  |

### Events

| Name          | Description                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open-change` | Notification after a user-gesture toggle: `detail.open` is the state the component has already set, and the handler writes it back to `open` so page state matches reality. `show()` / `close()` / `toggle()` and writing `open` directly dispatch nothing. The event is `bubbles` and `composed` and passes through ancestor hosts; when bound on an ancestor, filter by `event.target`. |

### Slots

| Name      | Description                                                                                                                                                                                                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `default` | The trigger. The whole slot is clickable, so a click anywhere in it counts as a toggle. `aria-expanded` is written to the first element in the slot, and `disabled` is added to it while disabled. `<web-ui-button>` syncs both to its inner `button`, so put an interactive element here. |
| `content` | Collapse content. When closed the content is non-interactive; `keep-mounted` keeps it mounted, `peek` exposes its head.                                                                                                                                                                    |

### Methods

| Name       | Description                                                                        |
| ---------- | ---------------------------------------------------------------------------------- |
| `show()`   | Expands: sets `open` to `true`; programmatic changes dispatch no `open-change`.    |
| `close()`  | Collapses: sets `open` to `false`; programmatic changes dispatch no `open-change`. |
| `toggle()` | Toggles expansion according to the current `open`.                                 |

### CSS Custom Properties

| Name                             | Description                                                               | Default                       |
| -------------------------------- | ------------------------------------------------------------------------- | ----------------------------- |
| `--wui-collapse-peek-edge-ratio` | Gradient length as a share of `peek`                                      | `0.4`                         |
| `--wui-collapse-peek-edge-max`   | Length cap, so a large `peek` does not calculate an overly long blur area | `112px`                       |
| `--wui-collapse-peek-edge`       | Explicit length, overriding the calculated default                        | -                             |
| `--wui-collapse-peek-edge-color` | Gradient start color at the clipping edge                                 | `var(--wui-color-page, #fff)` |
| `--wui-collapse-peek-edge-blur`  | Radius of the background blur on the same gradient area                   | `8px`                         |

## FAQ

### Why do show(), close(), and toggle() not fire open-change?

`open-change` is dispatched only for user-initiated trigger clicks, after the component has already updated `open` to its new value. Programmatic updates via `show()`, `close()`, `toggle()`, or setting `open` directly stay silent so handler write-backs cannot form a feedback loop. Not writing `detail.open` back will not revert the panel, but page state will drift out of sync.

### How should I structure the default trigger slot for accessibility?

Place an interactive element (`<button>`, `<web-ui-button>`, etc.) first in the `default` slot so users get focus and Enter/Space activation; plain text or `<span>` triggers are clickable but lack keyboard focus. The component writes `aria-expanded` (and `disabled` when disabled) only to the first element in the slot and does not write `aria-controls`. Because the entire `default` slot is clickable, avoid putting non-trigger explanatory text inside it.

### Why did an inner collapse trigger my outer open-change listener?

Clicks on an inner trigger do not toggle an outer `<web-ui-collapse>`, but `open-change` is both `bubbles` and `composed`, so inner events travel through ancestor hosts. Guard outer listeners with `if (event.target !== event.currentTarget) return`.

### How do default closed mode, keep-mounted, and peek differ?

By default, closed content is not rendered, so its internal scroll position is reset when reopened. With `keep-mounted`, closed content stays mounted at zero visible height while remaining non-interactive, preserving scroll position and layout measurements. Setting `peek` behaves like `keep-mounted` while exposing a non-interactive preview strip along the animation axis (collapsing to the content's actual size when shorter than `peek`):

```html
<web-ui-collapse peek="120px">
  <button type="button">Toggle</button>
  <div slot="content">Very long content: when closed only the first 120px shows</div>
</web-ui-collapse>
```

### Why does the peek edge fade disappear when peek is a percentage, and how do I customize it?

The clipping edge fade and blur length defaults to `peek` × `--wui-collapse-peek-edge-ratio` (`0.4`, capped by `--wui-collapse-peek-edge-max` at `112px`; set the ratio to `0` to turn it off). Because percentage `peek` values cannot be used to compute an edge fade length automatically, set `--wui-collapse-peek-edge` explicitly when using a percentage `peek`:

```html
<!-- Stronger fade: ratio 0.5 → a 120px peek gets a 60px fade -->
<web-ui-collapse peek="120px" style="--wui-collapse-peek-edge-ratio: 0.5">
  <button type="button">Toggle</button>
  <div slot="content">Very long content: the fade at the bottom of the 120px exposed area is stronger</div>
</web-ui-collapse>
```

### How do horizontal layout, overflow clipping, and reduced motion behave?

With `horizontal`, the host remains a block box—apply `flex` on the host to align trigger and content on one row, and note that content reflows as the width animates. Once an expand transition completes, the content wrapper switches to `overflow: visible` so focus rings and shadows are not clipped (clipping applies only while collapsed or animating). Durations follow `--wui-duration-collapse-enter` (`200ms`) and `--wui-duration-collapse-exit` (`160ms`), and animations are skipped under `motion="reduced"` or `prefers-reduced-motion`.
