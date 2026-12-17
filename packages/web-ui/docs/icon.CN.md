# Icon

[English](./icon.md) | 简体中文

将 Iconify 数据对象渲染为带 `aria-hidden="true"` 的 `<svg>` 图标，支持尺寸、颜色与旋转动画。

## 示例

### 基础用法

从 `@greypan/web-ui/icons` 导入图标对象，并通过 `icon` property 传入。

```tsx
import { lucideFolderOpen, lucideSearch, lucideSettings } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <span className="flex items-center gap-2">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
        搜索
      </span>
      <span className="flex items-center gap-2">
        <web-ui-icon icon={lucideFolderOpen}></web-ui-icon>
        打开项目
      </span>
      <span className="flex items-center gap-2">
        <web-ui-icon icon={lucideSettings}></web-ui-icon>
        设置
      </span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <span class="flex items-center gap-2">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
      搜索
    </span>
    <span class="flex items-center gap-2">
      <web-ui-icon :icon="lucideFolderOpen"></web-ui-icon>
      打开项目
    </span>
    <span class="flex items-center gap-2">
      <web-ui-icon :icon="lucideSettings"></web-ui-icon>
      设置
    </span>
  </div>
</template>

<script setup lang="ts">
import { lucideFolderOpen, lucideSearch, lucideSettings } from '@greypan/web-ui/icons'
</script>
```

### 自定义图标数据

直接向 `icon` 传入任意合法的 `IconifyIcon` 对象（手写或来自 `@iconify-json/*` 数据包）。

```tsx
const clock = {
  width: 24,
  height: 24,
  body: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2" d="M12 7v5l3 3"/>'
}

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <span className="flex items-center gap-2">
        <web-ui-icon icon={clock}></web-ui-icon>
        默认 16px
      </span>
      <span className="flex items-center gap-2">
        <web-ui-icon icon={clock} size={32} color="#007aff"></web-ui-icon>
        32px
      </span>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <span class="flex items-center gap-2">
      <web-ui-icon :icon="clock"></web-ui-icon>
      默认 16px
    </span>
    <span class="flex items-center gap-2">
      <web-ui-icon :icon="clock" :size="32" color="#007aff"></web-ui-icon>
      32px
    </span>
  </div>
</template>

<script setup lang="ts">
const clock = {
  width: 24,
  height: 24,
  body: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2" d="M12 7v5l3 3"/>'
}
</script>
```

### 尺寸

通过 `size`（像素，默认 `16`）按资产自身 viewBox 等比缩放图标。

```tsx
import { lucideStar } from '@greypan/web-ui/icons'

const sizes = [14, 18, 24, 32]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-end gap-6">
      {sizes.map(size => (
        <span key={size} className="flex flex-col items-center gap-2">
          <web-ui-icon icon={lucideStar} size={size}></web-ui-icon>
          <span className="text-xs text-(--wui-color-text-secondary)">{size}</span>
        </span>
      ))}
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-end gap-6">
    <span v-for="size in sizes" :key="size" class="flex flex-col items-center gap-2">
      <web-ui-icon :icon="lucideStar" :size="size"></web-ui-icon>
      <span class="text-xs text-(--wui-color-text-secondary)">{{ size }}</span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { lucideStar } from '@greypan/web-ui/icons'

const sizes = [14, 18, 24, 32]
</script>
```

### 颜色

通过 `color` 属性、`--wui-icon-color` 变量或继承文字颜色来设置图标配色。

```tsx
import { lucideHeart } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <span className="flex items-center gap-2 text-(--wui-color-danger)">
        <web-ui-icon icon={lucideHeart}></web-ui-icon>
        跟着文字颜色
      </span>
      <web-ui-icon icon={lucideHeart} color="#007aff"></web-ui-icon>
      <web-ui-icon icon={lucideHeart} className="[--wui-icon-color:#34c759]"></web-ui-icon>
      <web-ui-icon icon={lucideHeart} color="#007aff" className="[--wui-icon-color:#34c759]"></web-ui-icon>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <span class="flex items-center gap-2 text-(--wui-color-danger)">
      <web-ui-icon :icon="lucideHeart"></web-ui-icon>
      跟着文字颜色
    </span>
    <web-ui-icon :icon="lucideHeart" color="#007aff"></web-ui-icon>
    <web-ui-icon :icon="lucideHeart" class="[--wui-icon-color:#34c759]"></web-ui-icon>
    <web-ui-icon :icon="lucideHeart" color="#007aff" class="[--wui-icon-color:#34c759]"></web-ui-icon>
  </div>
</template>

<script setup lang="ts">
import { lucideHeart } from '@greypan/web-ui/icons'
</script>
```

### 旋转

开启 `spin` 为图标添加无限循环旋转动画，常用于加载指示。

```tsx
import { lucideLoaderCircle } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [spinning, setSpinning] = useState(true)

  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-icon icon={lucideLoaderCircle} size={24} spin={spinning}></web-ui-icon>
      <web-ui-checkbox checked={spinning} onChange={event => setSpinning(event.currentTarget.checked)}>
        旋转
      </web-ui-checkbox>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-icon :icon="lucideLoaderCircle" :size="24" :spin="spinning"></web-ui-icon>
    <web-ui-checkbox :checked="spinning" @change="spinning = $event.target.checked">旋转</web-ui-checkbox>
  </div>
</template>

<script setup lang="ts">
import { lucideLoaderCircle } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const spinning = ref(true)
</script>
```

### 与 button 组合

在 `<web-ui-button>` 的 `prefix` / `suffix` 插槽中使用图标，或搭配 `aria-label` 构成纯图标按钮。

```tsx
import { lucideChevronLeft, lucideDownload, lucideUpload } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button>
        <web-ui-icon slot="prefix" icon={lucideUpload}></web-ui-icon>
        上传
      </web-ui-button>
      <web-ui-button variant="secondary">
        <web-ui-icon slot="suffix" icon={lucideDownload}></web-ui-icon>
        下载
      </web-ui-button>
      <web-ui-button icon aria-label="上一页">
        <web-ui-icon icon={lucideChevronLeft}></web-ui-icon>
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button>
      <web-ui-icon slot="prefix" :icon="lucideUpload"></web-ui-icon>
      上传
    </web-ui-button>
    <web-ui-button variant="secondary">
      <web-ui-icon slot="suffix" :icon="lucideDownload"></web-ui-icon>
      下载
    </web-ui-button>
    <web-ui-button icon aria-label="上一页">
      <web-ui-icon :icon="lucideChevronLeft"></web-ui-icon>
    </web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronLeft, lucideDownload, lucideUpload } from '@greypan/web-ui/icons'
</script>
```

### 图标列表

遍历 `@greypan/web-ui/icons` 导出的 `iconGallery` 即可浏览全部内置图标及其 camelCase 导出名。

```tsx
import { iconGallery } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-4">
      {Object.entries(iconGallery).map(([name, icon]) => (
        <span key={name} className="flex min-w-0 w-full flex-col items-center gap-2">
          <web-ui-icon icon={icon}></web-ui-icon>
          <span className="w-full break-words text-center text-xs leading-tight text-(--wui-color-text-secondary)">
            {name}
          </span>
        </span>
      ))}
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-4">
    <span v-for="(icon, name) in iconGallery" :key="name" class="flex min-w-0 w-full flex-col items-center gap-2">
      <web-ui-icon :icon="icon"></web-ui-icon>
      <span class="w-full break-words text-center text-xs leading-tight text-(--wui-color-text-secondary)">
        {{ name }}
      </span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { iconGallery } from '@greypan/web-ui/icons'
</script>
```

## API

### 属性

| 名称    | 说明                                                       | 类型          | 默认值  |
| ------- | ---------------------------------------------------------- | ------------- | ------- |
| `icon`  | Iconify 数据对象；只能通过 property 传入，不接受图标名字。 | `IconifyIcon` | -       |
| `spin`  | 旋转动画。                                                 | `boolean`     | `false` |
| `size`  | 像素尺寸，同时写进 `<svg>` 的 `width` 与 `height`。        | `number`      | `16`    |
| `color` | 图标颜色；留空时先读 `--wui-icon-color`，再读文字颜色。    | `string`      | -       |

### CSS 自定义属性

| 名称                  | 说明                                                     | 默认值    |
| --------------------- | -------------------------------------------------------- | --------- |
| `--wui-icon-color`    | 图标颜色；被 `color` 属性覆盖                            | `inherit` |
| `--wui-duration-spin` | `spin` 的旋转周期；减少动态效果时放慢到 `1600ms`，不停止 | `600ms`   |

## FAQ

### 为什么 icon 只能传对象 property，不能传图标名称字符串？

`icon` 通过 property 接收 `IconifyIcon` 数据对象（`{ body, width?, height?, left?, top? }`），既支持按需打包，也允许直接传入任意手写或外部图标集数据而无需先注册。不传 `icon` 时不会渲染 `<svg>`。与 `spin`、`size`、`color` 不同，`icon` 不会同步反射为 HTML attribute。

### 图标颜色的优先级顺序是什么？

颜色按优先级依次取值：`color` 属性最高，其次是 `--wui-icon-color`，最后继承所在上下文的文字颜色（`currentColor`）。

### 如何为图标提供无障碍名称？

`<web-ui-icon>` 渲染为 `aria-hidden="true"` 且带 `user-select: none`，自身不提供无障碍名称。请依靠相邻可见文字，或在纯图标控件（如按钮）上设置 `aria-label`。

### 减少动态效果偏好下 spin 会停止吗？

在系统 `prefers-reduced-motion` 或 `<web-ui-theme motion="reduced">` 下，`--wui-duration-spin` 会从 `600ms` 放慢到 `1600ms` 而不会完全停止，避免加载指示看起来像界面卡死。

### 自定义图标被裁切或偏移怎么排查？

SVG 的 `viewBox` 取自 `IconifyIcon` 对象的 `left` / `top` / `width` / `height`，缺省为 `0 0 16 16`。手写图标对象时，请确保 `width` 与 `height` 与 SVG 路径的真实坐标系一致。
