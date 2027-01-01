# Image Preview

[English](./image-preview.md) | 简体中文

命令式全视口图片预览，通过 `imagePreview()` 打开并返回句柄以控制翻页、缩放、平移与关闭。

## 示例

### 单张图片

传入单张图片时支持缩放、重置、双击切换倍率，以及点击空白或按 Escape 关闭。

```tsx
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [{ src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' }]

export default function Demo() {
  return <web-ui-button onClick={() => imagePreview({ images: IMAGES })}>打开单张预览</web-ui-button>
}
```

```vue
<template>
  <web-ui-button @click="open">打开单张预览</web-ui-button>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [{ src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' }]

function open() {
  imagePreview({ images: IMAGES })
}
</script>
```

### 多张图片

传入多张图片时默认支持方向键循环切换，且导航、工具条等控件默认隐藏。

```tsx
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

export default function Demo() {
  return <web-ui-button onClick={() => imagePreview({ images: IMAGES })}>打开多张预览</web-ui-button>
}
```

```vue
<template>
  <web-ui-button @click="open">打开多张预览</web-ui-button>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

function open() {
  imagePreview({ images: IMAGES })
}
</script>
```

### 显示选项

按需分别开启 `nav`、`toolbar`、`closable` 与 `indicator` 以显示对应界面控件。

```tsx
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

export default function Demo() {
  return (
    <web-ui-button
      onClick={() => imagePreview({ images: IMAGES, nav: true, toolbar: true, closable: true, indicator: true })}
    >
      打开预览（全部控件）
    </web-ui-button>
  )
}
```

```vue
<template>
  <web-ui-button @click="open">打开预览（全部控件）</web-ui-button>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

function open() {
  imagePreview({ images: IMAGES, nav: true, toolbar: true, closable: true, indicator: true })
}
</script>
```

### 滑动

设置 `swipe: true` 后在 1x 下左右拖动即可切换多张图片，放大后拖动则自动改为平移。

```tsx
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

export default function Demo() {
  return (
    <web-ui-button onClick={() => imagePreview({ images: IMAGES, swipe: true, nav: true, indicator: true })}>
      打开并左右滑动
    </web-ui-button>
  )
}
```

```vue
<template>
  <web-ui-button @click="open">打开并左右滑动</web-ui-button>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

function open() {
  imagePreview({ images: IMAGES, swipe: true, nav: true, indicator: true })
}
</script>
```

### 禁止点击遮罩关闭

设置 `noBackdropClose: true` 禁止点击空白区域关闭，保留 Escape 与关闭按钮退出。

```tsx
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

export default function Demo() {
  return (
    <web-ui-button onClick={() => imagePreview({ images: IMAGES, noBackdropClose: true, closable: true })}>
      打开（点击空白不关闭）
    </web-ui-button>
  )
}
```

```vue
<template>
  <web-ui-button @click="open">打开（点击空白不关闭）</web-ui-button>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

function open() {
  imagePreview({ images: IMAGES, noBackdropClose: true, closable: true })
}
</script>
```

### Handle

通过返回的句柄调用 `goTo`、`zoomIn` 等方法，读取 `index` / `scale` 状态并等待 `closed` 兑现。

```tsx
import { imagePreview } from '@greypan/web-ui'
import { useState } from 'react'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

export default function Demo() {
  const [status, setStatus] = useState('尚未打开')

  function open() {
    const preview = imagePreview({ images: IMAGES, toolbar: true })
    // 切图会把缩放复位到 1x，所以先 goTo 再 zoomIn。
    preview.goTo(1)
    preview.zoomIn()
    setStatus(`第 ${preview.index + 1} 张 · 缩放 ${Math.round(preview.scale * 100)}%`)
    void preview.closed.then(() => setStatus('预览已关闭'))
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button onClick={open}>打开并跳到第 2 张</web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">{status}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button @click="open">打开并跳到第 2 张</web-ui-button>
    <output class="text-sm text-(--wui-color-text-secondary)">{{ status }}</output>
  </div>
</template>

<script setup lang="ts">
import { imagePreview } from '@greypan/web-ui'
import { ref } from 'vue'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

const status = ref('尚未打开')

function open() {
  const preview = imagePreview({ images: IMAGES, toolbar: true })
  // 切图会把缩放复位到 1x，所以先 goTo 再 zoomIn。
  preview.goTo(1)
  preview.zoomIn()
  status.value = `第 ${preview.index + 1} 张 · 缩放 ${Math.round(preview.scale * 100)}%`
  void preview.closed.then(() => {
    status.value = '预览已关闭'
  })
}
</script>
```

## API

### 选项

| 名称              | 说明                                                                                                                                                                                                                                                                                                                                                                                                     | 类型                     | 默认值  |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ------- |
| `images`          | 图片列表，至少一项；每项为 `{ src, alt?, placeholder?, width?, height? }`。`placeholder` 为可选占位图（如缩略图）URL，原图加载完成前先展示并居中叠加 `box` 形态加载动画，就绪后淡入覆盖；同时提供正有限数 `width` 与 `height`（原图固有像素宽高）时，原图按 `min(原图, 舞台)` 渲染且占位图与其精确对齐；带 `placeholder` 但未提供有效尺寸时，原图与占位图都按舞台 contain 拟合，避免加载前后渲染框跳变。 | `ImagePreviewItem[]`     | —       |
| `index`           | 初始图片索引，越界时钳制到有效区间。                                                                                                                                                                                                                                                                                                                                                                     | `number`                 | `0`     |
| `loop`            | 首尾循环切换。                                                                                                                                                                                                                                                                                                                                                                                           | `boolean`                | `true`  |
| `target`          | 用于解析最近主题的 overlay 容器的触发元素。                                                                                                                                                                                                                                                                                                                                                              | `Element`                | —       |
| `container`       | 显式挂载容器，优先级高于主题作用域。                                                                                                                                                                                                                                                                                                                                                                     | `HTMLElement`            | —       |
| `nav`             | 展示上一张 / 下一张按钮。                                                                                                                                                                                                                                                                                                                                                                                | `boolean`                | `false` |
| `toolbar`         | 展示缩放工具条。                                                                                                                                                                                                                                                                                                                                                                                         | `boolean`                | `false` |
| `closable`        | 展示关闭按钮。                                                                                                                                                                                                                                                                                                                                                                                           | `boolean`                | `false` |
| `indicator`       | 展示「当前 / 总数」indicator。                                                                                                                                                                                                                                                                                                                                                                           | `boolean`                | `false` |
| `swipe`           | 1x 下允许左右滑动切图。                                                                                                                                                                                                                                                                                                                                                                                  | `boolean`                | `false` |
| `noScrollLock`    | 打开期间不锁定页面滚动。                                                                                                                                                                                                                                                                                                                                                                                 | `boolean`                | `false` |
| `noBackdropClose` | 点击图片以外的空白区域不关闭。                                                                                                                                                                                                                                                                                                                                                                           | `boolean`                | `false` |
| `ariaLabels`      | 按组覆盖内置无障碍名称（预览对话框 / 关闭 / 前后切换 / 缩放 / 重置 / 加载中）；未提供的键回退到内置英文文案。                                                                                                                                                                                                                                                                                            | `ImagePreviewAriaLabels` | —       |

### 方法

| 名称          | 说明                                                                            |
| ------------- | ------------------------------------------------------------------------------- |
| `next()`      | 切到下一张；`loop` 开启时末张回到首张，关闭时已在末张则不动作。                 |
| `prev()`      | 切到上一张；`loop` 开启时首张回到末张，关闭时已在首张则不动作。                 |
| `goTo(index)` | 跳到指定索引；`loop` 开启时按图片数取模，关闭时钳制到有效区间，切换后缩放复位。 |
| `zoomIn()`    | 放大一次（0.5），上限 4。                                                       |
| `zoomOut()`   | 缩小一次（0.5），下限 1。                                                       |
| `resetZoom()` | 缩放与平移复位：回到 1x 并居中。                                                |
| `close()`     | 关闭预览；句柄的 `closed` 在退场结束后兑现。                                    |

### 返回句柄

| 名称     | 说明                             | 类型                          |
| -------- | -------------------------------- | ----------------------------- |
| `index`  | 当前索引，关闭后保留最后一次的值 | `number`                      |
| `scale`  | 当前缩放倍率，区间 `[1, 4]`      | `number`                      |
| `images` | 归一化后的图片列表               | `readonly ImagePreviewItem[]` |
| `closed` | 退场结束且宿主移除后兑现         | `Promise<void>`               |

### CSS 自定义属性

| 名称                                | 说明                         | 默认值                                                       |
| ----------------------------------- | ---------------------------- | ------------------------------------------------------------ |
| `--wui-image-preview-overlay-bg`    | 全视口遮罩背景色（跟随主题） | `color-mix(in srgb, var(--wui-color-page) 88%, transparent)` |
| `--wui-image-preview-backdrop-blur` | 遮罩背景模糊半径             | `18px`                                                       |
| `--wui-image-preview-edge-gap`      | 控件到视口边缘的可见距离     | `20px`                                                       |
| `--wui-duration-swipe-settle`       | 轮播滑入/回位的过渡时长      | `220ms`                                                      |
| `--wui-ease-swipe`                  | 轮播滑入/回位的缓动曲线      | `cubic-bezier(0.32, 0.72, 0, 1)`                             |

## FAQ

### 如何指定预览挂载的主题作用域或容器？

不传 `container` 时，`imagePreview()` 默认挂载到根 `<web-ui-theme>` 的 overlay 容器（无主题时回退到全局默认容器）。传入 `target` 可按触发元素解析最近的主题作用域，传入 `container` 则优先挂载到指定的 `HTMLElement`。

### 如何通过返回句柄命令式控制已打开的预览？

`imagePreview()` 返回的句柄包含只读的 `index`、`scale`、`images` 与 `closed`（退场过渡结束后兑现），调用方法后可同步读到最新状态。由于切图会将缩放复位到 `1x`，请先调用 `goTo()` / `next()` / `prev()` 再调用 `zoomIn()`：

```ts
import { imagePreview } from '@greypan/web-ui'

function openPreview() {
  const preview = imagePreview({
    images: [{ src: '/a.jpg', alt: '图 A' }, { src: '/b.jpg' }],
    nav: true,
    toolbar: true,
    closable: true,
    indicator: true
  })

  preview.next()
  preview.zoomIn()
}
```

### 内置支持哪些键盘快捷键和指针手势？

方向键始终可切换图片（与 `nav` 无关），`+` / `-` 与鼠标滚轮缩放（`1x`–`4x`），`0` 重置缩放和平移，双击或触屏单指双击在 `1x` 与 `2x` 间切换，Escape 关闭。滚轮缩放锚定光标位置，双指捏合（始终开启）锚定两指中点，工具条、快捷键与双击锚定视口中心。预览打开期间，组件会在舞台元素上局部拦截 iOS Safari 的 `gesturestart` / `gesturechange` / `gestureend` 事件，避免双指捏合触发整页缩放。悬浮控件（计数器、关闭按钮、切图按钮与工具条）默认遵循 `--wui-safe-area-*`，需要接管时可在祖先上覆写 `--wui-safe-area-*: 0px`。单指或鼠标拖拽在任意倍率下均可平移图片（钳制在视口边界内），仅在 `swipe: true` 且 `1x` 时横向拖动用于切图。

### 为什么开启 noScrollLock 后滚轮仍不能滚动背景页面？

预览是铺满视口的模态层，滚轮与触摸手势会用于缩放和平移，因此 `noScrollLock` 仅取消页面级滚动锁定（如 PageDown、程序化滚动或外部滚动容器），不会让滚轮事件穿透到背景页面。
