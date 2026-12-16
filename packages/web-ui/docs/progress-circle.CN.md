# ProgressCircle

[English](./progress-circle.md) | 简体中文

progress-circle / 环形进度：基于 SVG 展示已知完成比例，支持 `ring`（环状）与 `pie`（饼状）两种形态。

## 示例

### 形态与基础用法

`variant` 默认为 `ring`，设为 `pie` 时切换为实心扇形饼状图。`value` 按 `0..max` 收敛，宿主始终带 `role="progressbar"`，用 `aria-label` 指定可访问名称。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle aria-label="环状进度 25%" value={25} showValue></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="环状进度 72%" value={72} showValue></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="饼状进度 40%" variant="pie" value={40}></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="饼状进度 85%" variant="pie" value={85}></web-ui-progress-circle>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-progress-circle aria-label="环状进度 25%" :value="25" show-value></web-ui-progress-circle>
    <web-ui-progress-circle aria-label="环状进度 72%" :value="72" show-value></web-ui-progress-circle>
    <web-ui-progress-circle aria-label="饼状进度 40%" variant="pie" :value="40"></web-ui-progress-circle>
    <web-ui-progress-circle aria-label="饼状进度 85%" variant="pie" :value="85"></web-ui-progress-circle>
  </div>
</template>
```

### 数值显示与方位

`show-value` 控制是否显示四舍五入后的百分比，`value-placement` 控制数值相对图形的方位（`center` / `left` / `right` / `top` / `bottom`，默认 `center`），与 `variant` 正交组合。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle
        aria-label="居中显示"
        value={68}
        showValue
        valuePlacement="center"
      ></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="左侧显示" value={68} showValue valuePlacement="left"></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="右侧显示"
        value={68}
        showValue
        valuePlacement="right"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="上方显示"
        variant="pie"
        value={68}
        showValue
        valuePlacement="top"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="下方显示"
        variant="pie"
        value={68}
        showValue
        valuePlacement="bottom"
      ></web-ui-progress-circle>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-progress-circle
      aria-label="居中显示"
      :value="68"
      show-value
      value-placement="center"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="左侧显示"
      :value="68"
      show-value
      value-placement="left"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="右侧显示"
      :value="68"
      show-value
      value-placement="right"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="上方显示"
      variant="pie"
      :value="68"
      show-value
      value-placement="top"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="下方显示"
      variant="pie"
      :value="68"
      show-value
      value-placement="bottom"
    ></web-ui-progress-circle>
  </div>
</template>
```

### 自定义内容插槽

传入非空默认插槽时自动展示并覆盖内置百分比文本，无需额外设置 `show-value`。当插槽展示非百分比业务文案时，配合 `aria-valuetext` 为辅助技术提供完整读屏描述。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle aria-label="步骤进度" aria-valuetext="已完成 3 / 5 步" max={5} value={3}>
        3/5
      </web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="存储配额"
        aria-valuetext="已用 192 GB，共 256 GB"
        variant="pie"
        max={256}
        value={192}
        valuePlacement="right"
      >
        192 / 256 GB
      </web-ui-progress-circle>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-progress-circle aria-label="步骤进度" aria-valuetext="已完成 3 / 5 步" :max="5" :value="3">
      3/5
    </web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="存储配额"
      aria-valuetext="已用 192 GB，共 256 GB"
      variant="pie"
      :max="256"
      :value="192"
      value-placement="right"
    >
      192 / 256 GB
    </web-ui-progress-circle>
  </div>
</template>
```

### 样式定制

尺寸、文字大小、描边相对宽度、端点样式、颜色与间距均由 CSS Custom Properties 控制。`--wui-progress-circle-stroke-width` 为对应 `100×100` viewBox 坐标系的无单位数值（夹紧至 `0..50`）。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle
        aria-label="成功色大环"
        className="[--wui-progress-circle-size:72px] [--wui-progress-circle-font-size:16px] [--wui-progress-circle-stroke-width:14] [--wui-progress-circle-fill-color:var(--wui-color-success)]"
        value={84}
        showValue
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="平头细环"
        className="[--wui-progress-circle-size:64px] [--wui-progress-circle-stroke-width:4] [--wui-progress-circle-linecap:butt]"
        value={56}
        showValue
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="大号饼状图"
        variant="pie"
        className="[--wui-progress-circle-size:64px] [--wui-progress-circle-fill-color:var(--wui-color-warning)]"
        value={60}
      ></web-ui-progress-circle>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-progress-circle
      aria-label="成功色大环"
      class="[--wui-progress-circle-size:72px] [--wui-progress-circle-font-size:16px] [--wui-progress-circle-stroke-width:14] [--wui-progress-circle-fill-color:var(--wui-color-success)]"
      :value="84"
      show-value
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="平头细环"
      class="[--wui-progress-circle-size:64px] [--wui-progress-circle-stroke-width:4] [--wui-progress-circle-linecap:butt]"
      :value="56"
      show-value
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="大号饼状图"
      variant="pie"
      class="[--wui-progress-circle-size:64px] [--wui-progress-circle-fill-color:var(--wui-color-warning)]"
      :value="60"
    ></web-ui-progress-circle>
  </div>
</template>
```

## API

### 属性

| 名称              | 说明                                                                | 类型                                                 | 默认值     |
| ----------------- | ------------------------------------------------------------------- | ---------------------------------------------------- | ---------- |
| `value`           | 当前完成量，按 `0..max` 收敛；非法数值回退为 `0`。                  | `number`                                             | `0`        |
| `max`             | 完成量上限；非有限值或非正值回退为 `100`。                          | `number`                                             | `100`      |
| `variant`         | 图形形态：`ring` 为环状图，`pie` 为实心扇形饼状图；非法值回退默认。 | `'ring' \| 'pie'`                                    | `'ring'`   |
| `show-value`      | 无自定义默认插槽时，显示四舍五入后的百分比文本。                    | `boolean`                                            | `false`    |
| `value-placement` | 数值或插槽相对图形的方位，与 `variant` 正交；非法值回退默认。       | `'center' \| 'left' \| 'right' \| 'top' \| 'bottom'` | `'center'` |

### 插槽

| 名称    | 说明                                                               |
| ------- | ------------------------------------------------------------------ |
| default | 自定义数值或状态内容；存在非空内容时自动展示并覆盖内置百分比文本。 |

### CSS 自定义属性

| 名称                                 | 说明                                                                              | 默认值                                    |
| ------------------------------------ | --------------------------------------------------------------------------------- | ----------------------------------------- |
| `--wui-progress-circle-size`         | 图形直径（宽高）。                                                                | `48px`                                    |
| `--wui-progress-circle-stroke-width` | `ring` 模式的描边相对宽度（无单位数值，对应 `100×100` viewBox，夹紧至 `0..50`）。 | `12`                                      |
| `--wui-progress-circle-linecap`      | `ring` 模式的端点样式（`round` / `butt` / `square`）。                            | `round`                                   |
| `--wui-progress-circle-track-color`  | `track` 颜色。                                                                    | `var(--wui-color-surface-track, #eeeef3)` |
| `--wui-progress-circle-fill-color`   | `indicator` 完成部分颜色。                                                        | `var(--wui-color-accent, #0088fe)`        |
| `--wui-progress-circle-gap`          | 非 `center` 位置时 `svg` 与 `value` 之间的间距。                                  | `var(--wui-space-2, 8px)`                 |
| `--wui-progress-circle-font-size`    | 内置百分比或默认插槽文字大小。                                                    | `var(--wui-font-size-caption, 12px)`      |

### 构件

公开样式部件为 `base`、`svg`、`track`、`indicator` 与 `value`。`--wui-progress-dashoffset` 由组件按进度写入 `indicator` 的内联样式，不能从外部覆盖。

### 无障碍

宿主承担 `progressbar` 语义，并始终维护 `aria-valuemin`、`aria-valuemax` 与 `aria-valuenow`。未提供 `aria-label` 或 `aria-labelledby` 时，名称为内置英文 `Progress`。`web-ui-progress-circle` 仅用于已知确定进度；不确定加载场景请使用 `web-ui-spinner`。

依据 ARIA 规范，`role="progressbar"` 具有 `childrenPresentational: true` 语义：内置百分比文本仅作视觉呈现，当默认插槽渲染非百分比业务信息时，应配合 `aria-valuetext` 提供完整读屏描述，且不要在插槽内放置按钮或链接等可交互控件。
