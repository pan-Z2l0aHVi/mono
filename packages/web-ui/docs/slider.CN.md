# Slider

[English](./slider.md) | 简体中文

范围 slider 组件，支持刻度标记、垂直方向、键盘导航与表单集成。

## 示例

### 基础用法

通过 `min`、`max`、`step` 约束取值范围与步进（默认 `0`–`100`、步进 `1`），并用 `disabled` 禁用交互。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-6">
      <web-ui-slider aria-label="音量"></web-ui-slider>
      <web-ui-slider aria-label="亮度" min={0} max={100} step={5} value={40}></web-ui-slider>
      <web-ui-slider aria-label="禁用的音量" min={0} max={100} step={5} value={65} disabled></web-ui-slider>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-6">
    <web-ui-slider aria-label="音量"></web-ui-slider>
    <web-ui-slider aria-label="亮度" :min="0" :max="100" :step="5" :value="40"></web-ui-slider>
    <web-ui-slider aria-label="禁用的音量" :min="0" :max="100" :step="5" :value="65" disabled></web-ui-slider>
  </div>
</template>
```

### 刻度

通过 `marks` 沿 track 显示按 `step` 分布且可点击取值的刻度点。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-8">
      <web-ui-slider aria-label="刻度步进 10" marks step={10} value={40}></web-ui-slider>
      <web-ui-slider aria-label="刻度步进 25" marks step={25} value={50}></web-ui-slider>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-8">
    <web-ui-slider aria-label="刻度步进 10" marks :step="10" :value="40"></web-ui-slider>
    <web-ui-slider aria-label="刻度步进 25" marks :step="25" :value="50"></web-ui-slider>
  </div>
</template>
```

### 垂直方向

使用 `vertical` 将 track 设为竖直方向，数值由下往上递增。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [brightness, setBrightness] = useState(60)
  const [volume, setVolume] = useState(30)

  return (
    <div className="flex items-start gap-10">
      <div className="flex flex-col items-center gap-3">
        <web-ui-slider
          aria-label="垂直亮度"
          vertical
          value={brightness}
          onInput={event => setBrightness(event.currentTarget.value)}
        ></web-ui-slider>
        <span className="text-xs text-(--wui-color-text-secondary)">{brightness}</span>
      </div>

      <div className="flex flex-col items-center gap-3">
        <web-ui-slider
          aria-label="垂直音量"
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
        aria-label="垂直亮度"
        vertical
        :value="brightness"
        @input="brightness = $event.currentTarget.value"
      ></web-ui-slider>
      <span class="text-xs text-(--wui-color-text-secondary)">{{ brightness }}</span>
    </div>

    <div class="flex flex-col items-center gap-3">
      <web-ui-slider
        aria-label="垂直音量"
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

### input 和 change 事件

演示拖拽时持续派发 `input`，以及松手、点击 track 或键盘调节提交时派发 `change`。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [inputValue, setInputValue] = useState(40)
  const [changeValue, setChangeValue] = useState(40)

  return (
    <div className="flex flex-wrap items-center gap-5">
      <web-ui-slider
        aria-label="事件演示"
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
      aria-label="事件演示"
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

### 表单值

通过 `name` 将当前值写入 `FormData`，并支持 `form.reset()` 恢复初始值。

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
      <web-ui-slider aria-label="表单音量" name="volume" step={5} value={40}></web-ui-slider>
      <web-ui-button type="submit">提交</web-ui-button>
      <web-ui-button
        onClick={() => {
          formRef.current?.reset()
          setSubmitted('')
        }}
      >
        重置
      </web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">
        {submitted === '' ? '尚未提交' : `volume=${submitted}`}
      </output>
    </form>
  )
}
```

```vue
<template>
  <form ref="form" class="flex flex-wrap items-center gap-4" @submit="onSubmit">
    <web-ui-slider aria-label="表单音量" name="volume" :step="5" :value="40"></web-ui-slider>
    <web-ui-button type="submit">提交</web-ui-button>
    <web-ui-button @click="reset">重置</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">
      {{ submitted === '' ? '尚未提交' : `volume=${submitted}` }}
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

### CSS 变量

通过 `--wui-slider-*` 变量自定义轴长、track 厚度与 thumb 尺寸。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-full flex-wrap items-end gap-8">
      <web-ui-slider
        aria-label="宽轨道"
        className="max-w-full [--wui-slider-width:300px] [--wui-slider-track-size:10px] [--wui-slider-thumb-thickness:26px] [--wui-slider-thumb-length:38px]"
        value={35}
      ></web-ui-slider>

      <web-ui-slider
        aria-label="窄轨道"
        className="max-w-full [--wui-slider-width:160px] [--wui-slider-track-size:2px] [--wui-slider-thumb-thickness:12px]"
        value={72}
      ></web-ui-slider>

      <web-ui-slider
        aria-label="垂直宽轨道"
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
      aria-label="宽轨道"
      class="max-w-full [--wui-slider-width:300px] [--wui-slider-track-size:10px] [--wui-slider-thumb-thickness:26px] [--wui-slider-thumb-length:38px]"
      :value="35"
    ></web-ui-slider>

    <web-ui-slider
      aria-label="窄轨道"
      class="max-w-full [--wui-slider-width:160px] [--wui-slider-track-size:2px] [--wui-slider-thumb-thickness:12px]"
      :value="72"
    ></web-ui-slider>

    <web-ui-slider
      aria-label="垂直宽轨道"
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

### 属性

| 名称              | 说明                                            | 类型      | 默认值  |
| ----------------- | ----------------------------------------------- | --------- | ------- |
| `disabled`        | 禁用状态。                                      | `boolean` | `false` |
| `marks`           | 显示刻度标记。                                  | `boolean` | `false` |
| `vertical`        | 垂直方向。                                      | `boolean` | `false` |
| `name`            | 表单字段名。                                    | `string`  | `''`    |
| `required`        | 只反射属性，不参与校验。                        | `boolean` | `false` |
| `aria-label`      | slider 的无障碍名称。                           | `string`  | -       |
| `aria-labelledby` | 指向提供 slider 无障碍名称的一个或多个元素 ID。 | `string`  | -       |
| `value`           | 当前值。                                        | `number`  | `0`     |
| `min`             | 最小值。                                        | `number`  | `0`     |
| `max`             | 最大值。                                        | `number`  | `100`   |
| `step`            | 步进值。                                        | `number`  | `1`     |

### 事件

| 名称     | 说明                                                         |
| -------- | ------------------------------------------------------------ |
| `input`  | 取值变化时派发；拖拽过程中连续派发。                         |
| `change` | 一次取值变更结束时派发：拖拽松手、点击轨道、每按一次调节键。 |

### 方法

| 名称      | 说明                              |
| --------- | --------------------------------- |
| `focus()` | 聚焦 `role="slider"` 的轨道元素。 |
| `blur()`  | 让轨道元素失焦。                  |

### 行为说明

支持 ArrowLeft/Right/Up/Down、Home/End、PageUp/PageDown 键盘导航。

组件用指针捕获处理鼠标、触控笔和触摸交互。宿主和接收触摸的轨道都声明 `touch-action: none`；拖拽激活期间还会阻止 `touchmove` 的默认滚动，避免 iOS Safari 在横向或纵向拖拽中接管手势。

thumb 静止时是正圆，直径取自 `--wui-slider-thumb-thickness`。按压或拖拽它本身时，它沿轨道方向展开成胶囊，厚度不变，长边取自 `--wui-slider-thumb-length`；横向 slider 沿宽度方向展开，纵向 slider 沿高度方向展开。按在轨道或刻度上只取值，thumb 保持静止。

### CSS 自定义属性

| 名称                           | 说明                              | 默认值  |
| ------------------------------ | --------------------------------- | ------- |
| `--wui-slider-width`           | slider 宽度                       | `200px` |
| `--wui-slider-vertical-height` | 垂直 slider 高度                  | `200px` |
| `--wui-slider-track-size`      | 轨道厚度                          | `6px`   |
| `--wui-slider-thumb-length`    | thumb 按压/拖拽态沿轨道方向的长边 | `24px`  |
| `--wui-slider-thumb-thickness` | thumb 厚度（静止态为正圆直径）    | `20px`  |
| `--wui-slider-marks-inset`     | 刻度内缩                          | `0`     |

## FAQ

### 如何为 Slider 提供无障碍名称？

请为每个 `<web-ui-slider>` 实例提供可区分的 `aria-label` 或 `aria-labelledby`，方便读屏软件识别其用途。

### marks 最多渲染多少刻度，点击刻度如何取值？

`marks` 按 `step` 间距最多渲染 100 段；当 `step` 相对 `min`–`max` 过密时只绘制前 100 段。开启 `marks` 后，点击 track 或刻度行都会吸附到最近的刻度，落在两刻度中间时按半格就近取整。

### 拖拽、点击与键盘操作时 input 和 change 何时触发？

拖拽过程中 `input` 连续触发，松手时仅在数值确实改变后派发一次 `change`。点击 track 空白处计为一次变更；使用键盘调节键且数值变化时，每次按键依次派发 `input` 与 `change`。
