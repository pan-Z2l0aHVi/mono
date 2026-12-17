# SVG Draw Lines

[English](./svg-draw-lines.md) | 简体中文

SVG 线条绘制动画容器，直接对插槽内原 SVG 几何元素做动画而不克隆 DOM，支持正向画入与反向收回。

## 示例

### 基础用法

对默认插槽中的 SVG 内容自动播放画入动画，可通过 `duration` 设置时长。

```tsx
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const lines = useRef<WebUiSvgDrawLines>(null)

  return (
    <div className="flex flex-col items-center gap-3">
      <web-ui-svg-draw-lines ref={lines} duration={1200}>
        <svg
          viewBox="0 0 24 24"
          width="48"
          height="48"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 12 L10 18 L20 6"></path>
        </svg>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" onClick={() => lines.current?.replay()}>
        重播
      </web-ui-button>
      <span className="text-xs text-(--wui-color-text-secondary)">挂载后自动画入一次</span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-center gap-3">
    <web-ui-svg-draw-lines ref="lines" :duration="1200">
      <svg
        viewBox="0 0 24 24"
        width="48"
        height="48"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M4 12 L10 18 L20 6"></path>
      </svg>
    </web-ui-svg-draw-lines>
    <web-ui-button variant="secondary" @click="lines?.replay()">重播</web-ui-button>
    <span class="text-xs text-(--wui-color-text-secondary)">挂载后自动画入一次</span>
  </div>
</template>

<script setup lang="ts">
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const lines = useTemplateRef<WebUiSvgDrawLines>('lines')
</script>
```

### 描边图形

同时对所有受支持的 SVG 几何元素（`path`、`rect`、`circle`、`line`、`polyline`、`polygon`、`ellipse`）执行画入动画。

```tsx
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const pathLine = useRef<WebUiSvgDrawLines>(null)
  const rectCircle = useRef<WebUiSvgDrawLines>(null)
  const poly = useRef<WebUiSvgDrawLines>(null)
  const closedPath = useRef<WebUiSvgDrawLines>(null)

  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-6 pb-4">
      <div className="flex flex-col items-center gap-2">
        <web-ui-svg-draw-lines ref={pathLine}>
          <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M5 45 L35 10 L65 45"></path>
            <line x1="65" y1="45" x2="95" y2="10"></line>
          </svg>
        </web-ui-svg-draw-lines>
        <web-ui-button variant="secondary" onClick={() => pathLine.current?.replay()}>
          重播
        </web-ui-button>
        <span className="text-xs text-(--wui-color-text-secondary)">路径 + 直线</span>
      </div>

      <div className="flex flex-col items-center gap-2">
        <web-ui-svg-draw-lines ref={rectCircle}>
          <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="6" y="12" width="38" height="38"></rect>
            <circle cx="75" cy="31" r="18"></circle>
          </svg>
        </web-ui-svg-draw-lines>
        <web-ui-button variant="secondary" onClick={() => rectCircle.current?.replay()}>
          重播
        </web-ui-button>
        <span className="text-xs text-(--wui-color-text-secondary)">矩形 + 圆</span>
      </div>

      <div className="flex flex-col items-center gap-2">
        <web-ui-svg-draw-lines ref={poly}>
          <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="6,52 22,12 38,52"></polyline>
            <polygon points="60,52 78,12 96,52"></polygon>
          </svg>
        </web-ui-svg-draw-lines>
        <web-ui-button variant="secondary" onClick={() => poly.current?.replay()}>
          重播
        </web-ui-button>
        <span className="text-xs text-(--wui-color-text-secondary)">折线 + 多边形</span>
      </div>

      <div className="flex flex-col items-center gap-2">
        <web-ui-svg-draw-lines ref={closedPath}>
          <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 10 L44 10 L44 44 L6 44 Z"></path>
            <ellipse cx="76" cy="28" rx="18" ry="11"></ellipse>
          </svg>
        </web-ui-svg-draw-lines>
        <web-ui-button variant="secondary" onClick={() => closedPath.current?.replay()}>
          重播
        </web-ui-button>
        <span className="text-xs text-(--wui-color-text-secondary)">闭合 path（以 Z 收尾）+ ellipse</span>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-end gap-x-8 gap-y-6 pb-4">
    <div class="flex flex-col items-center gap-2">
      <web-ui-svg-draw-lines ref="pathLine">
        <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M5 45 L35 10 L65 45"></path>
          <line x1="65" y1="45" x2="95" y2="10"></line>
        </svg>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" @click="pathLine?.replay()">重播</web-ui-button>
      <span class="text-xs text-(--wui-color-text-secondary)">路径 + 直线</span>
    </div>

    <div class="flex flex-col items-center gap-2">
      <web-ui-svg-draw-lines ref="rectCircle">
        <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="6" y="12" width="38" height="38"></rect>
          <circle cx="75" cy="31" r="18"></circle>
        </svg>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" @click="rectCircle?.replay()">重播</web-ui-button>
      <span class="text-xs text-(--wui-color-text-secondary)">矩形 + 圆</span>
    </div>

    <div class="flex flex-col items-center gap-2">
      <web-ui-svg-draw-lines ref="poly">
        <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="6,52 22,12 38,52"></polyline>
          <polygon points="60,52 78,12 96,52"></polygon>
        </svg>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" @click="poly?.replay()">重播</web-ui-button>
      <span class="text-xs text-(--wui-color-text-secondary)">折线 + 多边形</span>
    </div>

    <div class="flex flex-col items-center gap-2">
      <web-ui-svg-draw-lines ref="closedPath">
        <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M6 10 L44 10 L44 44 L6 44 Z"></path>
          <ellipse cx="76" cy="28" rx="18" ry="11"></ellipse>
        </svg>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" @click="closedPath?.replay()">重播</web-ui-button>
      <span class="text-xs text-(--wui-color-text-secondary)">闭合 path（以 Z 收尾）+ ellipse</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const pathLine = useTemplateRef<WebUiSvgDrawLines>('pathLine')
const rectCircle = useTemplateRef<WebUiSvgDrawLines>('rectCircle')
const poly = useTemplateRef<WebUiSvgDrawLines>('poly')
const closedPath = useTemplateRef<WebUiSvgDrawLines>('closedPath')
</script>
```

### 时长与缓动

通过 `duration` 与 `easing` 自定义播放时长与 CSS 缓动曲线。

```tsx
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fast = useRef<WebUiSvgDrawLines>(null)
  const slow = useRef<WebUiSvgDrawLines>(null)
  const bounce = useRef<WebUiSvgDrawLines>(null)

  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-6 pb-4">
      <div className="flex flex-col items-center gap-2">
        <web-ui-svg-draw-lines ref={fast} duration={400}>
          <svg
            viewBox="0 0 100 40"
            width="100"
            height="40"
            overflow="visible"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M5 30 Q25 0 50 30 T95 30"></path>
          </svg>
        </web-ui-svg-draw-lines>
        <web-ui-button variant="secondary" onClick={() => fast.current?.replay()}>
          重播
        </web-ui-button>
        <span className="text-xs text-(--wui-color-text-secondary)">400ms · 线性（默认）</span>
      </div>

      <div className="flex flex-col items-center gap-2">
        <web-ui-svg-draw-lines ref={slow} duration={1600} easing="ease-out">
          <svg
            viewBox="0 0 100 40"
            width="100"
            height="40"
            overflow="visible"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M5 30 Q25 0 50 30 T95 30"></path>
          </svg>
        </web-ui-svg-draw-lines>
        <web-ui-button variant="secondary" onClick={() => slow.current?.replay()}>
          重播
        </web-ui-button>
        <span className="text-xs text-(--wui-color-text-secondary)">1600ms · 缓出</span>
      </div>

      <div className="flex flex-col items-center gap-2">
        <web-ui-svg-draw-lines ref={bounce} duration={1600} easing="cubic-bezier(0.68, -0.55, 0.27, 1.55)">
          <svg
            viewBox="0 0 100 40"
            width="100"
            height="40"
            overflow="visible"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M5 30 Q25 0 50 30 T95 30"></path>
          </svg>
        </web-ui-svg-draw-lines>
        <web-ui-button variant="secondary" onClick={() => bounce.current?.replay()}>
          重播
        </web-ui-button>
        <span className="text-xs text-(--wui-color-text-secondary)">1600ms · 越过端点的曲线</span>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-end gap-x-8 gap-y-6 pb-4">
    <div class="flex flex-col items-center gap-2">
      <web-ui-svg-draw-lines ref="fast" :duration="400">
        <svg
          viewBox="0 0 100 40"
          width="100"
          height="40"
          overflow="visible"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path d="M5 30 Q25 0 50 30 T95 30"></path>
        </svg>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" @click="fast?.replay()">重播</web-ui-button>
      <span class="text-xs text-(--wui-color-text-secondary)">400ms · 线性（默认）</span>
    </div>

    <div class="flex flex-col items-center gap-2">
      <web-ui-svg-draw-lines ref="slow" :duration="1600" easing="ease-out">
        <svg
          viewBox="0 0 100 40"
          width="100"
          height="40"
          overflow="visible"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path d="M5 30 Q25 0 50 30 T95 30"></path>
        </svg>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" @click="slow?.replay()">重播</web-ui-button>
      <span class="text-xs text-(--wui-color-text-secondary)">1600ms · 缓出</span>
    </div>

    <div class="flex flex-col items-center gap-2">
      <web-ui-svg-draw-lines ref="bounce" :duration="1600" easing="cubic-bezier(0.68, -0.55, 0.27, 1.55)">
        <svg
          viewBox="0 0 100 40"
          width="100"
          height="40"
          overflow="visible"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path d="M5 30 Q25 0 50 30 T95 30"></path>
        </svg>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" @click="bounce?.replay()">重播</web-ui-button>
      <span class="text-xs text-(--wui-color-text-secondary)">1600ms · 越过端点的曲线</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const fast = useTemplateRef<WebUiSvgDrawLines>('fast')
const slow = useTemplateRef<WebUiSvgDrawLines>('slow')
const bounce = useTemplateRef<WebUiSvgDrawLines>('bounce')
</script>
```

### 多条路径与嵌套

并行收集并动画化同一 `<svg>` 中的多条 `<path>`、多个并排 `<svg>` 及任意层级的 `<g>` 嵌套。

```tsx
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const lines = useRef<WebUiSvgDrawLines>(null)

  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-svg-draw-lines ref={lines} duration={1400}>
        <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 54 L30 10 L54 54"></path>
          <path d="M14 38 L46 38"></path>
        </svg>
        <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" strokeWidth="2">
          <g>
            <g>
              <circle cx="30" cy="30" r="18"></circle>
              <path d="M62 12 L92 48"></path>
            </g>
          </g>
        </svg>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" onClick={() => lines.current?.replay()}>
        重播
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-svg-draw-lines ref="lines" :duration="1400">
      <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M6 54 L30 10 L54 54"></path>
        <path d="M14 38 L46 38"></path>
      </svg>
      <svg viewBox="0 0 100 60" width="100" height="60" fill="none" stroke="currentColor" stroke-width="2">
        <g>
          <g>
            <circle cx="30" cy="30" r="18"></circle>
            <path d="M62 12 L92 48"></path>
          </g>
        </g>
      </svg>
    </web-ui-svg-draw-lines>
    <web-ui-button variant="secondary" @click="lines?.replay()">重播</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const lines = useTemplateRef<WebUiSvgDrawLines>('lines')
</script>
```

### 嵌套 shadow root

支持穿透并动画化嵌套开放 shadow root（如 `<web-ui-icon>`）中的几何元素。

```tsx
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { lucideStar } from '@greypan/web-ui/icons'
import { useRef } from 'react'

export default function Demo() {
  const lines = useRef<WebUiSvgDrawLines>(null)

  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-svg-draw-lines ref={lines} duration={1400} easing="ease-in-out">
        <svg
          viewBox="0 0 24 24"
          width="40"
          height="40"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M12 5 V19"></path>
          <path d="M5 12 H19"></path>
        </svg>
        <web-ui-icon icon={lucideStar} size={40}></web-ui-icon>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" onClick={() => lines.current?.replay()}>
        重播
      </web-ui-button>
      <span className="text-xs text-(--wui-color-text-secondary)">左边是 light DOM，右边是 icon 的 shadow root</span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-svg-draw-lines ref="lines" :duration="1400" easing="ease-in-out">
      <svg
        viewBox="0 0 24 24"
        width="40"
        height="40"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      >
        <path d="M12 5 V19"></path>
        <path d="M5 12 H19"></path>
      </svg>
      <web-ui-icon :icon="lucideStar" :size="40"></web-ui-icon>
    </web-ui-svg-draw-lines>
    <web-ui-button variant="secondary" @click="lines?.replay()">重播</web-ui-button>
    <span class="text-xs text-(--wui-color-text-secondary)">左边是 light DOM，右边是 icon 的 shadow root</span>
  </div>
</template>

<script setup lang="ts">
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { lucideStar } from '@greypan/web-ui/icons'
import { useTemplateRef } from 'vue'

const lines = useTemplateRef<WebUiSvgDrawLines>('lines')
</script>
```

### 禁用自动播放

使用 `no-autoplay` 关闭首次自动播放，保持完整描边直到手动调用 `replay()`。

```tsx
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { lucideCheck } from '@greypan/web-ui/icons'
import { useRef } from 'react'

export default function Demo() {
  const lines = useRef<WebUiSvgDrawLines>(null)

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-svg-draw-lines ref={lines} noAutoplay easing="ease-out">
        <web-ui-icon icon={lucideCheck} size={48}></web-ui-icon>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" onClick={() => lines.current?.replay()}>
        replay()
      </web-ui-button>
      <span className="text-xs text-(--wui-color-text-secondary)">挂载时静止在完整描边</span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-svg-draw-lines ref="lines" no-autoplay easing="ease-out">
      <web-ui-icon :icon="lucideCheck" :size="48"></web-ui-icon>
    </web-ui-svg-draw-lines>
    <web-ui-button variant="secondary" @click="lines?.replay()">replay()</web-ui-button>
    <span class="text-xs text-(--wui-color-text-secondary)">挂载时静止在完整描边</span>
  </div>
</template>

<script setup lang="ts">
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { lucideCheck } from '@greypan/web-ui/icons'
import { useTemplateRef } from 'vue'

const lines = useTemplateRef<WebUiSvgDrawLines>('lines')
</script>
```

### 手动重播

通过 `replay()` 重播画入，并通过 `replay({ reverse: true })` 沿原路径反向收回。

```tsx
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const lines = useRef<WebUiSvgDrawLines>(null)

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-svg-draw-lines ref={lines} duration={900} easing="ease-in-out">
        <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M7.5 12.5 L10.5 15.5 L16.5 9"></path>
        </svg>
      </web-ui-svg-draw-lines>
      <web-ui-button variant="secondary" onClick={() => lines.current?.replay()}>
        画入
      </web-ui-button>
      <web-ui-button variant="secondary" onClick={() => lines.current?.replay({ reverse: true })}>
        反向收回
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-svg-draw-lines ref="lines" :duration="900" easing="ease-in-out">
      <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10"></circle>
        <path d="M7.5 12.5 L10.5 15.5 L16.5 9"></path>
      </svg>
    </web-ui-svg-draw-lines>
    <web-ui-button variant="secondary" @click="lines?.replay()">画入</web-ui-button>
    <web-ui-button variant="secondary" @click="lines?.replay({ reverse: true })">反向收回</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import type { WebUiSvgDrawLines } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const lines = useTemplateRef<WebUiSvgDrawLines>('lines')
</script>
```

## API

### 属性

| 名称          | 说明                                        | 类型      | 默认值     |
| ------------- | ------------------------------------------- | --------- | ---------- |
| `duration`    | 动画时长（毫秒），限制在 0 到 30000。       | `number`  | `1000`     |
| `easing`      | CSS 缓动函数；浏览器不支持时回退 `linear`。 | `string`  | `'linear'` |
| `no-autoplay` | 关闭内容首次出现时的自动播放。              | `boolean` | `false`    |

### Slot

| 名称      | 说明                  |
| --------- | --------------------- |
| `default` | 需要动画的 SVG 内容。 |

### 方法

| 名称               | 说明                                                                                                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `replay(options?)` | 停止当前播放并重新开始；每次调用都会重新收集子树里的几何元素。`options.reverse` 为 `true` 时沿原路径收回。返回的 Promise 在动画全部结束后兑现，没有目标元素或当前主题范围启用减少动态效果时立即兑现。 |

### 行为说明

三个属性都会同步为 attribute。

动画目标是 light DOM 和所有开放 shadow root 里的 `path`、`rect`、`circle`、`line`、`polyline`、`polygon`、`ellipse` 元素。

### 自动播放

插槽内容第一次稳定时，组件自动播放一次画入。设置 `no-autoplay` 后内容保持资产原样，由调用方决定何时播放。

### 收回末态

收回后留下的空白，是被动画几何元素上的内联样式；嵌套的开放 shadow root 里的节点（例如 `<web-ui-icon>` 里的节点）也一样。

克隆这些节点（`cloneNode`、`innerHTML` 往返）会连空白一起复制，重新挂载也不会恢复描边。要重新显示就调用 `replay()`。

两层 `<web-ui-svg-draw-lines>` 不能覆盖同一批几何元素。否则内层收回留下的空白会被外层当作自己的值。

## FAQ

### 单个实例内可以让多条路径错峰逐条播放吗？

不能。单个实例内收集到的全部几何元素会同时开始并同时结束，不提供延迟或错峰；如需逐条播放，请使用多个 `<web-ui-svg-draw-lines>` 实例。

### 修改 duration 或 easing 何时生效？

`duration`（钳制在 `0`–`30000` ms，非数字回退为 `1000`）与 `easing` 均在每次播放开始时读取。动画进行中修改属性不会影响当前播放，将在下一次 `replay()` 时生效。

### 反向收回后 DOM 会处于什么状态，实例可以嵌套吗？

`replay({ reverse: true })` 会在被动画几何元素（含开放 shadow root 内节点）上以内联样式保留空白末态；克隆或重新挂载节点都会带走该空白，需再次调用 `replay()` 才能重新显示。不要让两层 `<web-ui-svg-draw-lines>` 覆盖同一批几何元素，否则外层会把内层收回后的空白当作基准值。闭合的 shadow root 会被跳过。
