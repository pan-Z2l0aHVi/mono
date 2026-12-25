# Spinner

[English](./spinner.md) | 简体中文

加载 spinner 组件，支持在页面中声明式渲染，也支持通过 `WebUiSpinner.show()` / `hide()` 挂载全屏覆盖层。

## 示例

### 基础用法

使用 `size`（像素）和 `color` 渲染不同尺寸与颜色的行内 spinner。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-end gap-6">
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner size={16}></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">16</span>
      </span>
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">24（默认）</span>
      </span>
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner size={48} aria-label="正在提交"></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">48，另给无障碍名</span>
      </span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-end gap-6">
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner :size="16"></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">16</span>
    </span>
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">24（默认）</span>
    </span>
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner :size="48" aria-label="正在提交"></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">48，另给无障碍名</span>
    </span>
  </div>
</template>
```

### 视觉变体

默认 `variant="icon"` 只渲染旋转图标；`variant="box"` 为图标增加类似 iOS HUD 风格的深色半透明圆角矩形背景与白色前景，叠加在图像或复杂内容区上方时依旧清晰可见。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200">
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
          <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
          <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
          <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
        </svg>
        <web-ui-spinner size={28} variant="icon"></web-ui-spinner>
      </div>
      <div className="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200">
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
          <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
          <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
          <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
        </svg>
        <web-ui-spinner size={28} variant="box"></web-ui-spinner>
      </div>
      <div className="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200">
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
          <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
          <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
          <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
        </svg>
        <web-ui-spinner size={28} variant="box" description="正在加载图像"></web-ui-spinner>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <div
      class="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200"
    >
      <svg class="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
        <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
        <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
        <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
      </svg>
      <web-ui-spinner :size="28" variant="icon"></web-ui-spinner>
    </div>
    <div
      class="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200"
    >
      <svg class="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
        <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
        <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
        <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
      </svg>
      <web-ui-spinner :size="28" variant="box"></web-ui-spinner>
    </div>
    <div
      class="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200"
    >
      <svg class="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
        <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
        <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
        <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
      </svg>
      <web-ui-spinner :size="28" variant="box" description="正在加载图像"></web-ui-spinner>
    </div>
  </div>
</template>
```

### 描述文本

通过 `description` 属性或 `description` slot 添加加载说明文本。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-6">
      <web-ui-spinner size={32} description="正在加载数据"></web-ui-spinner>
      <web-ui-spinner size={32}>
        <span slot="description" className="text-sm text-(--wui-color-text-secondary)">
          正在加载数据 · 第 2 / 5 步
        </span>
      </web-ui-spinner>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-6">
    <web-ui-spinner :size="32" description="正在加载数据"></web-ui-spinner>
    <web-ui-spinner :size="32">
      <span slot="description" class="text-sm text-(--wui-color-text-secondary)"> 正在加载数据 · 第 2 / 5 步 </span>
    </web-ui-spinner>
  </div>
</template>
```

### 全屏实例

通过 `WebUiSpinner.show()` 挂载不阻塞交互的全屏 spinner，并通过 `duration` 或 `WebUiSpinner.hide()` 关闭；传入 `variant: 'box'` 可在全屏居中展示带深色半透明圆角背景的 HUD。

```tsx
import { WebUiSpinner } from '@greypan/web-ui'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button onClick={() => WebUiSpinner.show()}>show()</web-ui-button>
      <web-ui-button onClick={() => WebUiSpinner.hide()}>hide()</web-ui-button>
      <web-ui-button onClick={() => WebUiSpinner.show({ size: 16 })}>小（16px）</web-ui-button>
      <web-ui-button onClick={() => WebUiSpinner.show({ size: 64, duration: 2000 })}>大（64px）</web-ui-button>
      <web-ui-button onClick={() => WebUiSpinner.show({ description: '正在同步云端文件，约 10 秒', duration: 10000 })}>
        带说明，10 秒
      </web-ui-button>
      <web-ui-button
        onClick={() => WebUiSpinner.show({ variant: 'box', size: 32, description: '正在处理中', duration: 2000 })}
      >
        box 变体（2 秒）
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button @click="show">show()</web-ui-button>
    <web-ui-button @click="hide">hide()</web-ui-button>
    <web-ui-button @click="showSmall">小（16px）</web-ui-button>
    <web-ui-button @click="showLarge">大（64px）</web-ui-button>
    <web-ui-button @click="showWithDescription">带说明，10 秒</web-ui-button>
    <web-ui-button @click="showBox">box 变体（2 秒）</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { WebUiSpinner } from '@greypan/web-ui'

function show() {
  WebUiSpinner.show()
}

function hide() {
  WebUiSpinner.hide()
}

function showSmall() {
  WebUiSpinner.show({ size: 16 })
}

function showLarge() {
  WebUiSpinner.show({ size: 64, duration: 2000 })
}

function showWithDescription() {
  WebUiSpinner.show({ description: '正在同步云端文件，约 10 秒', duration: 10000 })
}

function showBox() {
  WebUiSpinner.show({ variant: 'box', size: 32, description: '正在处理中', duration: 2000 })
}
</script>
```

### 速度

在宿主上覆盖 `--wui-duration-spinner` 以调整旋转周期。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner size={32}></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">800ms（默认）</span>
      </span>
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner size={32} className="[--wui-duration-spinner:400ms]"></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">400ms</span>
      </span>
      <span className="flex flex-col items-center gap-2">
        <web-ui-spinner size={32} className="[--wui-duration-spinner:1600ms]"></web-ui-spinner>
        <span className="text-xs text-(--wui-color-text-secondary)">1600ms</span>
      </span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner :size="32"></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">800ms（默认）</span>
    </span>
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner :size="32" class="[--wui-duration-spinner:400ms]"></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">400ms</span>
    </span>
    <span class="flex flex-col items-center gap-2">
      <web-ui-spinner :size="32" class="[--wui-duration-spinner:1600ms]"></web-ui-spinner>
      <span class="text-xs text-(--wui-color-text-secondary)">1600ms</span>
    </span>
  </div>
</template>
```

## API

### 属性

| 名称          | 说明                                                                                                    | 类型              | 默认值   |
| ------------- | ------------------------------------------------------------------------------------------------------- | ----------------- | -------- |
| `size`        | 旋转器像素尺寸。                                                                                        | `number`          | `24`     |
| `variant`     | 视觉变体：`icon` 仅渲染图标，`box` 增加深色半透明圆角矩形背景与垂直居中布局；非法值回退为 `'icon'`。    | `'icon' \| 'box'` | `'icon'` |
| `description` | 说明文字，由组件排版（居中、最大 240px；`icon` 下取次要文本色，`box` 下取 `--wui-spinner-box-color`）。 | `string`          | `''`     |
| `color`       | indicator 颜色，CSS 颜色值；为空时默认跟随当前 `variant` 的前景色。                                     | `string`          | `''`     |

### Slot

| 名称          | 说明                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| `description` | 说明的第二条通道：内容原样交给你排版，与属性同时给就画两行；`variant="box"` 下默认继承浅色前景并居中。 |

### 选项

| 名称          | 说明                                                               | 类型              | 默认值   |
| ------------- | ------------------------------------------------------------------ | ----------------- | -------- |
| `size`        | 实例尺寸；只在为真值时写入实例的 `size`，`0` 被忽略而留默认 `24`。 | `number`          | `24`     |
| `variant`     | 实例视觉变体；支持 `'icon'` 与 `'box'`，非法值回退为 `'icon'`。    | `'icon' \| 'box'` | `'icon'` |
| `description` | 实例说明文字，使用属性这条通道；空串等于不设置。                   | `string`          | `''`     |
| `color`       | 实例 indicator 颜色，CSS 颜色值；空串等于不设置。                  | `string`          | `''`     |
| `duration`    | 大于 `0` 时到期自动 `hide()`；不传或 `0` 时实例一直存在。          | `number`          | -        |

### 方法

| 名称                          | 说明                                                                                                                                                                                   |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WebUiSpinner.show(options?)` | 在主题的 overlay 容器（无主题时为主体的默认 overlay 容器）挂载一个全屏实例并返回它；实例非模态，不拦截页面交互与滚动。新实例挂载时移除上一个命令式实例，`duration` 到期调用 `hide()`。 |
| `WebUiSpinner.hide()`         | 关闭实例的 dialog，清除 `duration` 计时器，并把 `show()` 挂载的实例从 overlay 容器移除；没有实例时不做任何事。                                                                         |

### 行为说明

无障碍名由组件补齐：缺 `role` 就补 `status`，缺 `aria-label` 就补 `Loading`；两者都已存在时不做改写。

尺寸只有 `size` 这一个入口：在宿主上覆盖 `--wui-spinner-size` 不生效。

命令式实例挂载在主题的 overlay 容器里（没有主题作用域时挂主体的默认 overlay 容器），说明文字、速度（`--wui-duration-spinner`）和层级（`--wui-layer-loading`）因此都跟随主题。

组件不会替你收尾。`duration` 不传或为 `0` 时实例会一直存在，只有 `hide()` 或新实例顶替才会移除它。命令式实例不锁页面滚动。

### 颜色

`variant="icon"` 下，indicator 与说明文字默认取宿主的 `--wui-color-text-secondary`；`variant="box"` 下，组件统一使用深色半透明背景（`--wui-spinner-box-bg`）与白色前景（`--wui-spinner-box-color`），不随浅/深色主题反转，以保证覆盖在亮色或暗色图像内容区上时保持高对比度。

`color` 属性给任意 CSS 颜色值即可覆盖 indicator 颜色（声明式属性和 `show()` 的 `color` 选项均生效），不影响 `description` 文本颜色。使用 `description` slot 且在 `variant="box"` 下自行指定文字色时，需确保与深色半透明底保持足够对比度。

### CSS 自定义属性

| 名称                      | 说明                                              | 默认值                 |
| ------------------------- | ------------------------------------------------- | ---------------------- |
| `--wui-spinner-size`      | 旋转器宽高；覆盖无效，尺寸由 `size` 决定          | `24px`                 |
| `--wui-spinner-box-bg`    | `variant="box"` 的半透明背景色                    | `rgb(28 28 30 / 0.78)` |
| `--wui-spinner-box-color` | `variant="box"` 的默认 indicator 与说明文字颜色   | `#fff`                 |
| `--wui-duration-spinner`  | 旋转动画周期；减少动效时放慢到 `1600ms`，不会停止 | `800ms`                |
| `--wui-layer-loading`     | 命令式 overlay 的 `z-index`，属主题的层级 token   | `3000`                 |

## FAQ

### description 属性与 description slot 有什么区别？

`description` 属性由组件排版并渲染默认样式文本，`description` slot 则交由调用方自行排版；两者不互斥，同时提供会渲染两行。`variant="icon"` 下声明式实例将说明排在 spinner 右侧、全屏实例排在下方；`variant="box"` 下无论声明式还是全屏实例均在框内垂直居中排在下方。

### WebUiSpinner.show() 会阻塞页面交互或叠层吗？

不会。全屏 overlay 对指针事件透明，不拦截点击、焦点或页面滚动。重复调用 `show()` 会移除上一个命令式实例而不会叠层，`hide()` 会关闭实例并清除 `duration` 计时器。

### 为什么覆盖 --wui-spinner-size 无法改变尺寸？

调整尺寸请使用 `size` 属性或选项（像素值），直接覆盖 `--wui-spinner-size` 不生效。在 `show()` 中，`size: 0` 会被忽略并保持默认值 `24`。
