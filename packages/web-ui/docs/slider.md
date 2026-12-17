# Slider

English | [简体中文](./slider.CN.md)

A range slider supporting tick marks, vertical orientation, keyboard navigation, and form integration.

## Samples

### Basic

Configures the value range and increment with `min`, `max`, and `step`, and disables interaction with `disabled`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-6">
      <web-ui-slider aria-label="Volume"></web-ui-slider>
      <web-ui-slider aria-label="Brightness" min={0} max={100} step={5} value={40}></web-ui-slider>
      <web-ui-slider aria-label="Disabled volume" min={0} max={100} step={5} value={65} disabled></web-ui-slider>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-6">
    <web-ui-slider aria-label="Volume"></web-ui-slider>
    <web-ui-slider aria-label="Brightness" :min="0" :max="100" :step="5" :value="40"></web-ui-slider>
    <web-ui-slider aria-label="Disabled volume" :min="0" :max="100" :step="5" :value="65" disabled></web-ui-slider>
  </div>
</template>
```

### Tick marks

Displays clickable tick marks spaced by `step` along the track with `marks`.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-8">
      <web-ui-slider aria-label="Ticks with step 10" marks step={10} value={40}></web-ui-slider>
      <web-ui-slider aria-label="Ticks with step 25" marks step={25} value={50}></web-ui-slider>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-8">
    <web-ui-slider aria-label="Ticks with step 10" marks :step="10" :value="40"></web-ui-slider>
    <web-ui-slider aria-label="Ticks with step 25" marks :step="25" :value="50"></web-ui-slider>
  </div>
</template>
```

### Vertical orientation

Renders a vertical slider with `vertical`, increasing values from bottom to top.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [brightness, setBrightness] = useState(60)
  const [volume, setVolume] = useState(30)

  return (
    <div className="flex items-start gap-10">
      <div className="flex flex-col items-center gap-3">
        <web-ui-slider
          aria-label="Vertical brightness"
          vertical
          value={brightness}
          onInput={event => setBrightness(event.currentTarget.value)}
        ></web-ui-slider>
        <span className="text-xs text-(--wui-color-text-secondary)">{brightness}</span>
      </div>

      <div className="flex flex-col items-center gap-3">
        <web-ui-slider
          aria-label="Vertical volume"
          vertical
          marks
          step={10}
          value={volume}
          onInput={event => setVolume(event.currentTarget.value)}
        ></web-ui-slider>
        <span className="text-xs text-(--wui-color-text-secondary)">{volume}</span>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-start gap-10">
    <div class="flex flex-col items-center gap-3">
      <web-ui-slider
        aria-label="Vertical brightness"
        vertical
        :value="brightness"
        @input="brightness = $event.currentTarget.value"
      ></web-ui-slider>
      <span class="text-xs text-(--wui-color-text-secondary)">{{ brightness }}</span>
    </div>

    <div class="flex flex-col items-center gap-3">
      <web-ui-slider
        aria-label="Vertical volume"
        vertical
        marks
        :step="10"
        :value="volume"
        @input="volume = $event.currentTarget.value"
      ></web-ui-slider>
      <span class="text-xs text-(--wui-color-text-secondary)">{{ volume }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const brightness = ref(60)
const volume = ref(30)
</script>
```

### input and change

Demonstrates `input` firing continuously during drag and `change` firing once on value commit.

```tsx
import { useState } from 'react'

export default function Demo() {
  const [inputValue, setInputValue] = useState(40)
  const [changeValue, setChangeValue] = useState(40)

  return (
    <div className="flex flex-wrap items-center gap-5">
      <web-ui-slider
        aria-label="Event demo"
        marks
        step={5}
        min={10}
        max={90}
        value={inputValue}
        onInput={event => setInputValue(event.currentTarget.value)}
        onChange={event => setChangeValue(event.currentTarget.value)}
      ></web-ui-slider>
      <output className="text-sm text-(--wui-color-text-secondary)">
        input: {inputValue} / change: {changeValue}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-5">
    <web-ui-slider
      aria-label="Event demo"
      marks
      :step="5"
      :min="10"
      :max="90"
      :value="inputValue"
      @input="inputValue = $event.currentTarget.value"
      @change="changeValue = $event.currentTarget.value"
    ></web-ui-slider>
    <output class="text-sm text-(--wui-color-text-secondary)">
      input: {{ inputValue }} / change: {{ changeValue }}
    </output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const inputValue = ref(40)
const changeValue = ref(40)
</script>
```

### Form value

Submits the current value to `FormData` with `name` and restores the initial value on `form.reset()`.

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')

  return (
    <form
      ref={formRef}
      className="flex flex-wrap items-center gap-4"
      onSubmit={event => {
        event.preventDefault()
        const volume = new FormData(event.currentTarget).get('volume')
        setSubmitted(typeof volume === 'string' ? volume : '')
      }}
    >
      <web-ui-slider aria-label="Form volume" name="volume" step={5} value={40}></web-ui-slider>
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
        {submitted === '' ? 'Not submitted yet' : `volume=${submitted}`}
      </output>
    </form>
  )
}
```

```vue
<template>
  <form ref="form" class="flex flex-wrap items-center gap-4" @submit="onSubmit">
    <web-ui-slider aria-label="Form volume" name="volume" :step="5" :value="40"></web-ui-slider>
    <web-ui-button type="submit">Submit</web-ui-button>
    <web-ui-button @click="reset">Reset</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">
      {{ submitted === '' ? 'Not submitted yet' : `volume=${submitted}` }}
    </output>
  </form>
</template>

<script setup lang="ts">
import { useTemplateRef, ref } from 'vue'

const submitted = ref('')
const form = useTemplateRef('form')

function onSubmit(event: Event) {
  event.preventDefault()
  const volume = new FormData(event.currentTarget as HTMLFormElement).get('volume')
  submitted.value = typeof volume === 'string' ? volume : ''
}

function reset() {
  form.value?.reset()
  submitted.value = ''
}
</script>
```

### CSS variables

Customizes axis length, track thickness, and thumb dimensions via `--wui-slider-*` CSS variables.

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-full flex-wrap items-end gap-8">
      <web-ui-slider
        aria-label="Wide track"
        className="max-w-full [--wui-slider-width:300px] [--wui-slider-track-size:10px] [--wui-slider-thumb-thickness:26px] [--wui-slider-thumb-length:38px]"
        value={35}
      ></web-ui-slider>

      <web-ui-slider
        aria-label="Narrow track"
        className="max-w-full [--wui-slider-width:160px] [--wui-slider-track-size:2px] [--wui-slider-thumb-thickness:12px]"
        value={72}
      ></web-ui-slider>

      <web-ui-slider
        aria-label="Vertical wide track"
        vertical
        marks
        className="[--wui-slider-vertical-height:120px] [--wui-slider-track-size:8px] [--wui-slider-marks-inset:6px]"
        step={10}
        value={50}
      ></web-ui-slider>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-full flex-wrap items-end gap-8">
    <web-ui-slider
      aria-label="Wide track"
      class="max-w-full [--wui-slider-width:300px] [--wui-slider-track-size:10px] [--wui-slider-thumb-thickness:26px] [--wui-slider-thumb-length:38px]"
      :value="35"
    ></web-ui-slider>

    <web-ui-slider
      aria-label="Narrow track"
      class="max-w-full [--wui-slider-width:160px] [--wui-slider-track-size:2px] [--wui-slider-thumb-thickness:12px]"
      :value="72"
    ></web-ui-slider>

    <web-ui-slider
      aria-label="Vertical wide track"
      vertical
      marks
      class="[--wui-slider-vertical-height:120px] [--wui-slider-track-size:8px] [--wui-slider-marks-inset:6px]"
      :step="10"
      :value="50"
    ></web-ui-slider>
  </div>
</template>
```

## API

### Props

| Name              | Description                                                            | Type      | Default |
| ----------------- | ---------------------------------------------------------------------- | --------- | ------- |
| `disabled`        | Disabled state.                                                        | `boolean` | `false` |
| `marks`           | Shows tick marks.                                                      | `boolean` | `false` |
| `vertical`        | Vertical orientation.                                                  | `boolean` | `false` |
| `name`            | Form field name.                                                       | `string`  | `''`    |
| `required`        | Reflects the attribute only; does not take part in validation.         | `boolean` | `false` |
| `aria-label`      | Accessible name of the slider.                                         | `string`  | -       |
| `aria-labelledby` | IDs of one or more elements that provide the slider's accessible name. | `string`  | -       |
| `value`           | Current value.                                                         | `number`  | `0`     |
| `min`             | Minimum value.                                                         | `number`  | `0`     |
| `max`             | Maximum value.                                                         | `number`  | `100`   |
| `step`            | Step size.                                                             | `number`  | `1`     |

### Events

| Name     | Description                                                                                                                |
| -------- | -------------------------------------------------------------------------------------------------------------------------- |
| `input`  | Dispatched when the value changes; fires continuously during a drag.                                                       |
| `change` | Dispatched at the end of one value change: release after a drag, a click on the track, or each press of an adjustment key. |

### Methods

| Name      | Description                                     |
| --------- | ----------------------------------------------- |
| `focus()` | Focuses the track element with `role="slider"`. |
| `blur()`  | Blurs the track element.                        |

### Behavior

Supports ArrowLeft/Right/Up/Down, Home/End, and PageUp/PageDown keyboard navigation.

The component uses pointer capture for mouse, stylus, and touch interaction. Both the host and the touch track declare `touch-action: none`; while a drag is active the component also prevents the default `touchmove` scrolling, so iOS Safari does not take over the gesture during a horizontal or vertical drag.

At rest the thumb is a full circle with a diameter of `--wui-slider-thumb-thickness`. Pressing or dragging the thumb itself expands it into a pill along the track direction; its thickness stays the same and the long edge comes from `--wui-slider-thumb-length`. A horizontal slider expands along the width and a vertical slider along the height. Pressing the track or a tick only selects a value — the thumb stays at rest.

### CSS Custom Properties

| Name                           | Description                                                     | Default |
| ------------------------------ | --------------------------------------------------------------- | ------- |
| `--wui-slider-width`           | Slider width                                                    | `200px` |
| `--wui-slider-vertical-height` | Vertical slider height                                          | `200px` |
| `--wui-slider-track-size`      | Track thickness                                                 | `6px`   |
| `--wui-slider-thumb-length`    | Long edge of the thumb in pressed/dragged state along the track | `24px`  |
| `--wui-slider-thumb-thickness` | Thumb thickness (diameter of the circle when idle)              | `20px`  |
| `--wui-slider-marks-inset`     | Marks inset                                                     | `0`     |

## FAQ

### How should I provide an accessible name for Slider?

Provide a distinguishing `aria-label` or `aria-labelledby` on every `<web-ui-slider>` instance so screen readers can identify what the slider controls.

### How many tick marks can marks render, and how does clicking them work?

`marks` draws at most 100 segments spaced by `step`; if `step` is denser relative to `min`–`max`, only the first 100 segments are rendered. Clicking either the track or the tick row selects the nearest tick, rounding halfway clicks to the closer tick.

### When do input and change fire across drag, click, and keyboard interactions?

During a drag, `input` fires continuously and `change` fires once on release only if the value actually changed. Clicking the track fires one value change, and each keyboard adjustment key that changes the value fires `input` followed by `change`.
