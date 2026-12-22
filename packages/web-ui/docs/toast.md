# Toast

English | [简体中文](./toast.CN.md)

An imperative toast notification API (`toast()`) supporting type shortcuts, six viewport positions, ID-based merging, and programmatic closing.

## Samples

### Types and shortcuts

Four semantic states (`success`, `info`, `warning`, and `error`) previewed inline, with live triggers via `toast.success`, `toast.info`, `toast.warning`, and `toast.error`.

```tsx
import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex w-full flex-col items-start gap-4">
      <div className="flex flex-wrap gap-3">
        <web-ui-toast
          visible
          no-close-button
          type="success"
          heading="Changes saved"
          message="Synced to the cloud just now"
        ></web-ui-toast>
        <web-ui-toast
          visible
          no-close-button
          type="info"
          heading="Update ready"
          message="Version 2.4 is ready to install"
        ></web-ui-toast>
        <web-ui-toast
          visible
          no-close-button
          type="warning"
          heading="Storage almost full"
          message="92% of your 50 GB quota is in use"
        ></web-ui-toast>
        <web-ui-toast
          visible
          no-close-button
          type="error"
          heading="Export failed"
          message="Check your connection and try again"
        ></web-ui-toast>
      </div>
      <div className="flex flex-wrap gap-2">
        <web-ui-button
          variant="secondary"
          onClick={() => toast.success('Changes saved', { message: 'Synced to the cloud just now' })}
        >
          Trigger success
        </web-ui-button>
        <web-ui-button
          variant="secondary"
          onClick={() => toast.info('Update ready', { message: 'Version 2.4 is ready to install' })}
        >
          Trigger info
        </web-ui-button>
        <web-ui-button
          variant="secondary"
          onClick={() => toast.warning('Storage almost full', { message: '92% of your 50 GB quota is in use' })}
        >
          Trigger warning
        </web-ui-button>
        <web-ui-button
          variant="secondary"
          onClick={() => toast.error('Export failed', { message: 'Check your connection and try again' })}
        >
          Trigger error
        </web-ui-button>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col items-start gap-4">
    <div class="flex flex-wrap gap-3">
      <web-ui-toast
        visible
        no-close-button
        type="success"
        heading="Changes saved"
        message="Synced to the cloud just now"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="info"
        heading="Update ready"
        message="Version 2.4 is ready to install"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="warning"
        heading="Storage almost full"
        message="92% of your 50 GB quota is in use"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="error"
        heading="Export failed"
        message="Check your connection and try again"
      ></web-ui-toast>
    </div>
    <div class="flex flex-wrap gap-2">
      <web-ui-button variant="secondary" @click="showSuccess">Trigger success</web-ui-button>
      <web-ui-button variant="secondary" @click="showInfo">Trigger info</web-ui-button>
      <web-ui-button variant="secondary" @click="showWarning">Trigger warning</web-ui-button>
      <web-ui-button variant="secondary" @click="showError">Trigger error</web-ui-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

function showSuccess() {
  toast.success('Changes saved', { message: 'Synced to the cloud just now' })
}

function showInfo() {
  toast.info('Update ready', { message: 'Version 2.4 is ready to install' })
}

function showWarning() {
  toast.warning('Storage almost full', { message: '92% of your 50 GB quota is in use' })
}

function showError() {
  toast.error('Export failed', { message: 'Check your connection and try again' })
}

onBeforeUnmount(() => toast.clear())
</script>
```

### Positions

Places toasts at any of the six fixed viewport corners and edges via `position`.

```tsx
import { toast, type ToastPosition } from '@greypan/web-ui'
import { useEffect } from 'react'

const POSITIONS: ToastPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right'
]

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="grid max-w-md grid-cols-3 gap-2">
      {POSITIONS.map(position => (
        <web-ui-button key={position} full variant="secondary" onClick={() => toast.info(position, { position })}>
          {position}
        </web-ui-button>
      ))}
    </div>
  )
}
```

```vue
<template>
  <div class="grid max-w-md grid-cols-3 gap-2">
    <web-ui-button v-for="position in POSITIONS" :key="position" full variant="secondary" @click="notify(position)">
      {{ position }}
    </web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { toast, type ToastPosition } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

const POSITIONS: ToastPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right'
]

function notify(position: ToastPosition) {
  toast.info(position, { position })
}

onBeforeUnmount(() => toast.clear())
</script>
```

### Full options

Combines `heading`, `message`, `position`, `duration`, `closable`, and `showTimestamp` in a single `toast()` call.

```tsx
import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex flex-wrap gap-2">
      <web-ui-button
        onClick={() => {
          toast({
            heading: 'Saved',
            message: 'Changes written to the cloud',
            type: 'info',
            position: 'top-center',
            duration: 4000,
            closable: true,
            showTimestamp: true
          })
        }}
      >
        With heading and close button
      </web-ui-button>
      <web-ui-button
        variant="secondary"
        onClick={() => {
          toast({
            heading: 'Syncing in background',
            message: 'This notice closes automatically after 6 seconds',
            type: 'warning',
            position: 'bottom-right',
            duration: 6000,
            closable: false
          })
        }}
      >
        Without close button
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-2">
    <web-ui-button @click="notify">With heading and close button</web-ui-button>
    <web-ui-button variant="secondary" @click="notifyWithoutClose">Without close button</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

function notify() {
  toast({
    heading: 'Saved',
    message: 'Changes written to the cloud',
    type: 'info',
    position: 'top-center',
    duration: 4000,
    closable: true,
    showTimestamp: true
  })
}

function notifyWithoutClose() {
  toast({
    heading: 'Syncing in background',
    message: 'This notice closes automatically after 6 seconds',
    type: 'warning',
    position: 'bottom-right',
    duration: 6000,
    closable: false
  })
}

onBeforeUnmount(() => toast.clear())
</script>
```

### Merging into one toast

Reuses the same `id` to update an existing toast in place instead of creating a duplicate.

```tsx
import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

const UPLOAD_ID = 'demo-upload'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex flex-wrap gap-2">
      <web-ui-button onClick={() => toast.info('Uploading 0%', { id: UPLOAD_ID, duration: 0 })}>
        Start upload
      </web-ui-button>
      <web-ui-button variant="secondary" onClick={() => toast.info('Uploading 60%', { id: UPLOAD_ID })}>
        Progress 60%
      </web-ui-button>
      <web-ui-button
        variant="secondary"
        onClick={() => toast.success('Upload complete', { id: UPLOAD_ID, duration: 3000 })}
      >
        Finish
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-2">
    <web-ui-button @click="start">Start upload</web-ui-button>
    <web-ui-button variant="secondary" @click="progress">Progress 60%</web-ui-button>
    <web-ui-button variant="secondary" @click="finish">Finish</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

const UPLOAD_ID = 'demo-upload'

function start() {
  toast.info('Uploading 0%', { id: UPLOAD_ID, duration: 0 })
}

function progress() {
  toast.info('Uploading 60%', { id: UPLOAD_ID })
}

function finish() {
  toast.success('Upload complete', { id: UPLOAD_ID, duration: 3000 })
}

onBeforeUnmount(() => toast.clear())
</script>
```

### Closing

Dismisses a specific toast with `toast.close(id)` or clears all active toasts with `toast.clear()`.

```tsx
import { toast } from '@greypan/web-ui'
import { useEffect, useState } from 'react'

const DEMO_ID = 'demo-close'

export default function Demo() {
  const [last, setLast] = useState('—')

  useEffect(() => () => toast.clear(), [])

  function create() {
    const id = toast.info('Auto-close disabled', {
      id: DEMO_ID,
      duration: 0,
      message: 'This toast stays open until dismissed'
    })
    setLast(`created (${id})`)
  }

  function closeOne() {
    toast.close(DEMO_ID)
    setLast(`toast.close(${DEMO_ID})`)
  }

  function clearAll() {
    toast.clear()
    setLast('toast.clear()')
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap gap-2">
        <web-ui-button onClick={create}>Create persistent toast</web-ui-button>
        <web-ui-button variant="secondary" onClick={closeOne}>
          Close this one
        </web-ui-button>
        <web-ui-button variant="secondary" onClick={clearAll}>
          Clear all
        </web-ui-button>
      </div>
      <output className="text-sm text-(--wui-color-text-secondary)">Last action: {last}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <div class="flex flex-wrap gap-2">
      <web-ui-button @click="create">Create persistent toast</web-ui-button>
      <web-ui-button variant="secondary" @click="closeOne">Close this one</web-ui-button>
      <web-ui-button variant="secondary" @click="clearAll">Clear all</web-ui-button>
    </div>
    <output class="text-sm text-(--wui-color-text-secondary)">Last action: {{ last }}</output>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount, ref } from 'vue'

const DEMO_ID = 'demo-close'
const last = ref('—')

function create() {
  const id = toast.info('Auto-close disabled', {
    id: DEMO_ID,
    duration: 0,
    message: 'This toast stays open until dismissed'
  })
  last.value = `created (${id})`
}

function closeOne() {
  toast.close(DEMO_ID)
  last.value = `toast.close(${DEMO_ID})`
}

function clearAll() {
  toast.clear()
  last.value = 'toast.clear()'
}

onBeforeUnmount(() => toast.clear())
</script>
```

## API

### Options

| Name            | Description                                                                      | Type                  | Default        |
| --------------- | -------------------------------------------------------------------------------- | --------------------- | -------------- |
| `message`       | Body text; optional.                                                             | `string`              | `''`           |
| `type`          | Type: `success`, `info`, `warning`, `error`.                                     | `ToastType`           | `'info'`       |
| `duration`      | Auto-close time (ms); 0 means no auto-close; `error` defaults to `5000`.         | `number`              | `3000`         |
| `closable`      | Shows the close button.                                                          | `boolean`             | `true`         |
| `showTimestamp` | Shows the creation timestamp.                                                    | `boolean`             | `false`        |
| `action`        | Optional trailing action button (`ToastAction`); pass `null` on upsert to clear. | `ToastAction \| null` | `null`         |
| `id`            | Merge key: another call with the same `id` updates that toast.                   | `string`              | Auto-generated |
| `heading`       | Bold title; a plain string argument is written here.                             | `string`              | `''`           |
| `position`      | Screen position.                                                                 | `ToastPosition`       | `'top-right'`  |
| `target`        | Used to find the nearest theme overlay container.                                | `Element`             | -              |
| `container`     | Explicit mount container (highest precedence).                                   | `HTMLElement`         | -              |

### Methods

| Name                               | Description                                                                                         |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `toast(headingOrOptions)`          | Creates or updates a toast and returns its final id; a plain string is shorthand for `{ heading }`. |
| `toast.success(heading, options?)` | Creates a toast of type `success`.                                                                  |
| `toast.info(heading, options?)`    | Creates a toast of type `info`.                                                                     |
| `toast.warning(heading, options?)` | Creates a toast of type `warning`.                                                                  |
| `toast.error(heading, options?)`   | Creates a toast of type `error`; its default duration is `5000`, longer than the other types.       |
| `toast.close(id)`                  | Closes the toast with the given id in every phase it appears in.                                    |
| `toast.clear()`                    | Closes all current toasts at once.                                                                  |

### Behavior

The imperative entry has no other required step. `toast()` mounts the toast into the nearest theme overlay container itself, falling back to the global default container when there is no theme scope. `target` resolves the nearest theme scope. `container` specifies the mount container explicitly and takes precedence over the theme scope.

A plain string is a `heading` shorthand for both `toast()` and the four shortcuts: the string is never written to `message`. Pass `message` in the options to add a body line below it.

When a managed Web UI modal is open, automatically mounted toasts move to the active modal layer so they remain visible at the viewport edge. They return to their original overlay when that layer closes. An explicit `container` keeps its own mounting behavior; third-party modal layers are not managed automatically.

Toasts that are still unmounted within the same tick can still be rewritten by a call with the same `id`, producing only one toast.

Hovering or focusing inside the toast (for example on an action button) pauses the auto-close timer. Once the pointer leaves and focus exits, the timer resumes the remaining time instead of restarting the full count.

If `pointerleave` is missed during the pause (the pointer is dragged out of the window, or the element is moved or removed while hovered), the timer recovers as well, so the toast never stays on screen forever.

```ts
import { toast } from '@greypan/web-ui'

// Create
toast.success('Operation succeeded')
toast.error('Something went wrong', { duration: 5000 })
toast.info('Informational message')
toast.warning('Please note')

// With options
const id = toast({ message: 'Custom', type: 'info', position: 'bottom-right', duration: 4000, closable: true })

// Close
toast.close(id)
toast.clear()

// upsert: another call with the same id updates that toast instead of creating another
toast.error('Network connection lost, retrying…', { id: 'network' })
toast.error('Network connection lost (retry 2)', { id: 'network' })

// The full lifecycle of one toast
toast.info('Uploading 0%', { id: 'upload', duration: 0 })
toast.info('Uploading 60%', { id: 'upload' }) // duration omitted, the timer stays put
toast.success('Upload complete', { id: 'upload', duration: 3000 }) // type changed, countdown restarts
```

Every call returns the final id of that toast, so callers do not need to distinguish creation from update.

### upsert semantics

The result of calling again with the same `id`. Each item below lists the target state and the result:

- Mounted / returns the same id; the given fields are overwritten and the rest keep their values
- Still unmounted within the same tick / merged into that pending toast and takes effect once mounted, without producing a second one
- Closed or leaving / a new toast is created; the one that is leaving plays out its own exit animation

`duration` restarts the countdown only when it is passed explicitly (the exception is an active hover pause: the new value only takes effect after the pointer leaves); `message`, `heading`, and `type` do not touch the timer.

The `5000` default of `toast.error` is applied at creation time as a fallback and does not count as explicit, so repeated `toast.error(msg, { id })` calls do not reset the countdown.

A change of `position` moves the toast to the new position and preserves the remaining time. If the countdown has already expired, the toast exits directly instead of staying on screen.

`container` and `target` are fixed on the first call. Automatic migration between managed modal layers preserves the original theme scope.

### Close semantics

`toast.close(id)` covers every phase a toast can be in, including the two where it is not shown yet. Each item below lists the target state and the result:

- Shown / plays the exit animation and dispatches `toast-close` afterwards
- Mounted but not shown yet / `toast-close` is dispatched immediately
- Still unmounted within the same tick / it never appears and no event is dispatched
- Already leaving / no-op; that toast plays out its own exit

`toast.clear()` follows the same rules: queued entries are cancelled as well, and everything mounted is closed.

### Props

| Name              | Description                                                                           | Type                  | Default       |
| ----------------- | ------------------------------------------------------------------------------------- | --------------------- | ------------- |
| `type`            | Type: `success`, `info`, `warning`, `error`.                                          | `ToastType`           | `'info'`      |
| `position`        | Screen position.                                                                      | `ToastPosition`       | `'top-right'` |
| `heading`         | Bold title; the toast's only text line when `message` is empty.                       | `string`              | `''`          |
| `message`         | Body text.                                                                            | `string`              | `''`          |
| `duration`        | Auto-close time (ms); 0 means no auto-close; for `error` it falls back to `5000`.     | `number`              | `3000`        |
| `no-close-button` | Hides the close button.                                                               | `boolean`             | `false`       |
| `show-timestamp`  | Shows the creation timestamp.                                                         | `boolean`             | `false`       |
| `visible`         | Whether it is visible.                                                                | `boolean`             | `false`       |
| `toastId`         | Merge key; set only through the property, written by `toast()`.                       | `string`              | `''`          |
| `action`          | Trailing action button config (`{ label, onClick, dismissOnClick? }`); property only. | `ToastAction \| null` | `null`        |

### Events

| Name          | Description                                                              |
| ------------- | ------------------------------------------------------------------------ |
| `toast-close` | Dispatched after the exit finishes; `detail` contains `id` and `reason`. |

### Element properties and methods

Under the imperative entry, `toast()` writes these attributes of `<web-ui-toast>`: the merge key is written to `toastId` (which is set only through the property), and the others correspond one-to-one with the Props table above.

The element also exposes a set of instance methods: `show()` plays the entrance (sets `visible` to true) and starts the timer when `duration` is greater than 0.

`dismiss(reason?)` closes the toast and dispatches `toast-close`; when shown it plays the exit animation first, otherwise it dispatches immediately, and `reason` takes a `ToastCloseReason`, defaulting to `'programmatic'`.

`setDuration(ms)` updates `duration` and re-schedules the timer with the new value; an `ms` of 0 means no more auto-close.

`pauseAutoClose()` records the remaining time and pauses the timer, and is used as a pair with `resumeAutoClose()`.

`startAutoClose()` re-schedules the auto-close timer according to the current `duration`.

### CSS Custom Properties

| Name                            | Description                                                                                                                                                                                                                                                                                                      | Default |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `--wui-toast-viewport-gap`      | Visible distance from the toast to the viewport edge                                                                                                                                                                                                                                                             | `16px`  |
| `--wui-toast-container-padding` | Clearance reserved in the container for the soft drop shadow to paint                                                                                                                                                                                                                                            | `40px`  |
| `--wui-toast-top-offset`        | Extra top offset for top-positioned toast containers, used to clear a fixed header; only affects `top-*` positions. Containers also add `--wui-safe-area-*` automatically; if your `--wui-toast-top-offset` already includes `env(safe-area-inset-top)`, set `--wui-safe-area-top: 0px` to avoid double counting | `0px`   |

## FAQ

### When I pass a plain string to toast(), is it set as heading or message?

A plain string passed to `toast()` or any shortcut (`toast.success`, etc.) is always used as `heading`, never `message`. Pass `message` in the options object whenever you want a body line beneath the heading.

### Why does updating a toast with the same id sometimes not reset the countdown?

Updating `heading`, `message`, or `type` preserves the remaining countdown; only passing `duration` explicitly restarts it (taking effect after pointer leave if currently hovered). Note that `toast.error`'s `5000` ms default is a creation-time fallback, not an explicit value, so repeated `toast.error(msg, { id })` calls do not reset the timer. Use `duration: 0` to keep a toast open until closed manually.

### How do hover pausing and open modals affect toasts?

Hovering a toast pauses its auto-close timer and resumes the remaining time once the pointer leaves. Automatically mounted toasts migrate to the active managed Web UI modal layer so they stay visible, then return when the modal closes; an explicit `container` keeps its own mount target.
