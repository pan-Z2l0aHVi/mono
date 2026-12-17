# Progress

[English](./progress.md) | 简体中文

线性进度指示组件，通过 track 展示已知完成比例，并支持 `sport` 循环滑动形态。

## 示例

### 基础用法

通过 `value` 与 `aria-label` 展示基础的确定进度。

```tsx
export default function Demo() {
  return (
    <div className="grid w-full max-w-xl gap-5">
      <web-ui-progress aria-label="资料完善度" value={24}></web-ui-progress>
      <web-ui-progress aria-label="上传进度" value={62}></web-ui-progress>
      <web-ui-progress aria-label="同步完成" value={100}></web-ui-progress>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full max-w-xl gap-5">
    <web-ui-progress aria-label="资料完善度" :value="24"></web-ui-progress>
    <web-ui-progress aria-label="上传进度" :value="62"></web-ui-progress>
    <web-ui-progress aria-label="同步完成" :value="100"></web-ui-progress>
  </div>
</template>
```

### 自定义范围

设置自定义 `max` 适配非 100 上限，并开启 `show-value` 在 track 右侧显示四舍五入后的百分比。

```tsx
export default function Demo() {
  return (
    <div className="grid w-full max-w-xl gap-5">
      <web-ui-progress aria-label="已选条目" max={40} value={12} showValue></web-ui-progress>
      <web-ui-progress aria-label="已用存储空间" max={256} value={192} showValue></web-ui-progress>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full max-w-xl gap-5">
    <web-ui-progress aria-label="已选条目" :max="40" :value="12" show-value></web-ui-progress>
    <web-ui-progress aria-label="已用存储空间" :max="256" :value="192" show-value></web-ui-progress>
  </div>
</template>
```

### 运动模式

开启 `sport` 让 indicator 以循环滑动短条形式呈现，同时保留确定进度语义。

```tsx
export default function Demo() {
  return (
    <div className="grid w-full max-w-xl gap-5">
      <web-ui-progress aria-label="文件校验中" value={35} sport></web-ui-progress>
      <web-ui-progress aria-label="索引构建中" max={200} value={130} sport showValue></web-ui-progress>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full max-w-xl gap-5">
    <web-ui-progress aria-label="文件校验中" :value="35" sport></web-ui-progress>
    <web-ui-progress aria-label="索引构建中" :max="200" :value="130" sport show-value></web-ui-progress>
  </div>
</template>
```

### 样式

通过 CSS 自定义属性调整 track 高度、圆角与填充色。

```tsx
export default function Demo() {
  return (
    <div className="grid w-full max-w-xl gap-5">
      <web-ui-progress
        aria-label="成功色进度"
        className="[--wui-progress-height:12px] [--wui-progress-fill-color:var(--wui-color-success)]"
        value={72}
        showValue
      ></web-ui-progress>
      <web-ui-progress
        aria-label="细轨道进度"
        className="[--wui-progress-height:4px] [--wui-progress-radius:2px]"
        value={38}
      ></web-ui-progress>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full max-w-xl gap-5">
    <web-ui-progress
      aria-label="成功色进度"
      class="[--wui-progress-height:12px] [--wui-progress-fill-color:var(--wui-color-success)]"
      :value="72"
      show-value
    ></web-ui-progress>
    <web-ui-progress
      aria-label="细轨道进度"
      class="[--wui-progress-height:4px] [--wui-progress-radius:2px]"
      :value="38"
    ></web-ui-progress>
  </div>
</template>
```

## API

### 属性

| 名称         | 说明                                               | 类型      | 默认值  |
| ------------ | -------------------------------------------------- | --------- | ------- |
| `value`      | 当前完成量，按 `0..max` 收敛；非法数值回退为 `0`。 | `number`  | `0`     |
| `max`        | 完成量上限；非有限值或非正值回退为 `100`。         | `number`  | `100`   |
| `sport`      | 运动模式：按进度定宽的方角短条非线性循环滑动。     | `boolean` | `false` |
| `show-value` | 在轨道右侧显示四舍五入后的百分比。                 | `boolean` | `false` |

### CSS 自定义属性

| 名称                            | 说明                       | 默认值                                            |
| ------------------------------- | -------------------------- | ------------------------------------------------- |
| `--wui-progress-gap`            | 轨道与数值文本之间的间距。 | `var(--wui-space-2, 8px)`                         |
| `--wui-progress-height`         | 轨道高度。                 | `8px`                                             |
| `--wui-progress-radius`         | 轨道与完成部分的圆角。     | `var(--wui-radius-control, calc(infinity * 1px))` |
| `--wui-progress-track-color`    | 轨道底色。                 | `var(--wui-color-surface-track, #eeeef3)`         |
| `--wui-progress-fill-color`     | 完成部分颜色。             | `var(--wui-color-accent, #0088fe)`                |
| `--wui-progress-sport-duration` | sport 动画周期。           | `calc(var(--wui-duration-spinner, 800ms) * 1.25)` |
| `--wui-progress-sport-easing`   | sport 动画缓动曲线。       | `cubic-bezier(0.65, 0, 0.35, 1)`                  |

## FAQ

### progress 支持不确定进度（indeterminate）吗？

不支持。`web-ui-progress` 只表达已知确定进度（写上 `indeterminate` 会被忽略，未给 `value` 时显示 `0%`）；不确定进度场景请使用 `<web-ui-spinner>`。即使在 `sport` 模式下，短条宽度仍反映 `value / max`，`aria-valuenow` 与 `show-value` 保持有效（减少动效设置下周期从 `1s` 放慢到 `2s` 而不会停止）。

### 除了 CSS 自定义属性，还可以如何定制内部样式？

宿主默认 `display: block; width: 100%`。需要更细的视觉控制时，可通过 `::part(...)` 选中 `base`、`track`、`indicator` 与 `value` 部件。`--wui-progress-percent` 与 `--wui-progress-sport-shift` 由组件写入 `indicator` 内联样式，不能从外部覆盖。

### progress 与 show-value 的无障碍行为是怎样的？

宿主始终维护 `role="progressbar"` 及 `aria-valuemin`、`aria-valuemax`、`aria-valuenow`，未提供 `aria-label` 或 `aria-labelledby` 时回退为内置英文 `Progress`。建议传入符合业务含义的名称；屏幕阅读器只读 ARIA 数值，不会重复朗读 `show-value` 文本。
