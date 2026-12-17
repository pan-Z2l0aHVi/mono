# Avatar

[English](./avatar.md) | 简体中文

按 `src` 展示头像图片，无图片或加载失败时依次回退到自定义 slot、`name` 首字母或默认人形图标。

## 示例

### 图片

通过 `src` 指定图片、`alt` 提供替代文本与无障碍名称，`size` 设置边长（px）。

```tsx
// 示例图是一段内联 SVG：语料不带二进制素材，也不依赖网络。
const photo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%234f46e5'/%3E%3Ccircle cx='48' cy='56' r='22' fill='%23c7d2fe'/%3E%3Ccircle cx='48' cy='92' r='26' fill='%23a5b4fc'/%3E%3C/svg%3E"

export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar src={photo} alt="Grey" size={40}></web-ui-avatar>
      <web-ui-avatar src={photo} alt="Grey" size={56}></web-ui-avatar>
      <web-ui-avatar src={photo} alt="Grey" size={80}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar :src="photo" alt="Grey" :size="40"></web-ui-avatar>
    <web-ui-avatar :src="photo" alt="Grey" :size="56"></web-ui-avatar>
    <web-ui-avatar :src="photo" alt="Grey" :size="80"></web-ui-avatar>
  </div>
</template>

<script setup lang="ts">
// 示例图是一段内联 SVG：语料不带二进制素材，也不依赖网络。
const photo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%234f46e5'/%3E%3Ccircle cx='48' cy='56' r='22' fill='%23c7d2fe'/%3E%3Ccircle cx='48' cy='92' r='26' fill='%23a5b4fc'/%3E%3C/svg%3E"
</script>
```

### 首字母回退

未设置 `src` 时，从 `name` 按空白切分的前两个词提取大写首字母，并按名称稳定映射到柔和低饱和色调。

```tsx
export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar name="Grey Pan" size={56}></web-ui-avatar>
      <web-ui-avatar name="Ada" size={56}></web-ui-avatar>
      <web-ui-avatar name="John Michael Doe" size={56}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar name="Grey Pan" :size="56"></web-ui-avatar>
    <web-ui-avatar name="Ada" :size="56"></web-ui-avatar>
    <web-ui-avatar name="John Michael Doe" :size="56"></web-ui-avatar>
  </div>
</template>
```

### 图标回退

`src`、`name` 与 `default` slot 均为空时，回退显示内置人形图标。

```tsx
export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar size={40}></web-ui-avatar>
      <web-ui-avatar size={56}></web-ui-avatar>
      <web-ui-avatar size={80}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar :size="40"></web-ui-avatar>
    <web-ui-avatar :size="56"></web-ui-avatar>
    <web-ui-avatar :size="80"></web-ui-avatar>
  </div>
</template>
```

### 尺寸

通过 `size`（px）统一缩放容器与回退内容，图片按 `object-fit: cover` 居中裁切。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-wrap items-end gap-4">
      <web-ui-avatar name="S" size={24}></web-ui-avatar>
      <web-ui-avatar name="M" size={32}></web-ui-avatar>
      <web-ui-avatar name="L" size={40}></web-ui-avatar>
      <web-ui-avatar name="XL" size={56}></web-ui-avatar>
      <web-ui-avatar name="XXL" size={80}></web-ui-avatar>
      <web-ui-avatar name="Huge" size={120}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap items-end gap-4">
    <web-ui-avatar name="S" :size="24"></web-ui-avatar>
    <web-ui-avatar name="M" :size="32"></web-ui-avatar>
    <web-ui-avatar name="L" :size="40"></web-ui-avatar>
    <web-ui-avatar name="XL" :size="56"></web-ui-avatar>
    <web-ui-avatar name="XXL" :size="80"></web-ui-avatar>
    <web-ui-avatar name="Huge" :size="120"></web-ui-avatar>
  </div>
</template>
```

### 正方形

设置 `shape="square"` 将图片、首字母和默认图标统一渲染为圆角方形。

```tsx
// 示例图是一段内联 SVG：语料不带二进制素材，也不依赖网络。
const photo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%234f46e5'/%3E%3Ccircle cx='48' cy='56' r='22' fill='%23c7d2fe'/%3E%3Ccircle cx='48' cy='92' r='26' fill='%23a5b4fc'/%3E%3C/svg%3E"

export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar src={photo} alt="Grey" shape="square" size={56}></web-ui-avatar>
      <web-ui-avatar name="Grey Pan" shape="square" size={56}></web-ui-avatar>
      <web-ui-avatar shape="square" size={56}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar :src="photo" alt="Grey" shape="square" :size="56"></web-ui-avatar>
    <web-ui-avatar name="Grey Pan" shape="square" :size="56"></web-ui-avatar>
    <web-ui-avatar shape="square" :size="56"></web-ui-avatar>
  </div>
</template>

<script setup lang="ts">
// 示例图是一段内联 SVG：语料不带二进制素材，也不依赖网络。
const photo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%234f46e5'/%3E%3Ccircle cx='48' cy='56' r='22' fill='%23c7d2fe'/%3E%3Ccircle cx='48' cy='92' r='26' fill='%23a5b4fc'/%3E%3C/svg%3E"
</script>
```

### 加载失败

图片加载失败时自动回退到 `name` 首字母或默认图标，不会显示破图。

```tsx
export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar src="/avatars/missing.png" name="Grey Pan" size={56}></web-ui-avatar>
      <web-ui-avatar src="/avatars/missing.png" size={56}></web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar src="/avatars/missing.png" name="Grey Pan" :size="56"></web-ui-avatar>
    <web-ui-avatar src="/avatars/missing.png" :size="56"></web-ui-avatar>
  </div>
</template>
```

### 自定义回退内容

在 `default` slot 中放入元素节点以替代首字母或默认图标回退。

```tsx
export default function Demo() {
  return (
    <div className="flex items-center gap-4">
      <web-ui-avatar size={56}>
        <span className="text-sm font-bold text-(--wui-color-accent)">VIP</span>
      </web-ui-avatar>

      <web-ui-avatar name="Grey Pan" size={56}>
        <span className="text-lg">客</span>
      </web-ui-avatar>
    </div>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-4">
    <web-ui-avatar :size="56">
      <span class="text-sm font-bold text-(--wui-color-accent)">VIP</span>
    </web-ui-avatar>

    <web-ui-avatar name="Grey Pan" :size="56">
      <span class="text-lg">客</span>
    </web-ui-avatar>
  </div>
</template>
```

## API

### 属性

| 名称    | 说明                                | 类型                   | 默认值     |
| ------- | ----------------------------------- | ---------------------- | ---------- |
| `src`   | 图片 URL；留空或加载失败时回退。    | `string`               | `''`       |
| `alt`   | 图片替代文本。                      | `string`               | `''`       |
| `name`  | 展示名称，用于首字母回退。          | `string`               | `''`       |
| `size`  | avatar 边长（px）。                 | `number`               | `40`       |
| `shape` | 形状：`circle`（默认）或 `square`。 | `'circle' \| 'square'` | `'circle'` |

### Slot

| 名称      | 说明                                       |
| --------- | ------------------------------------------ |
| `default` | 图片加载失败时的回退内容，替代默认首字母。 |

## FAQ

### 回退优先级是什么？可以同时传 src 和 default slot 吗？

内容按 `src` → `default` slot（需包含至少一个元素子节点）→ `name` 首字母 → 内置人形图标的顺序回退。更换 `src` 会清除上一次的失败记录并重新加载。不要同时传入 `src` 与 `default` slot 内容：`src` 加载成功时，slot 内容会叠加在图片之上。

### 不含空格的名字（如中文）如何提取首字母？

首字母取 `name` 按空白切分后前两个词的第一个字符并转大写，因此中文等不含空格的名字只会取到第一个字（例如 `潘某某` 显示为 `潘`）。若需显示两个字符，请手动加空格或改用 `default` slot。

### 无障碍名称是如何确定的？

无障碍名称按 `alt` → `name` 的顺序取值，取到后设置 `role="img"` 与 `aria-label`。两者均为空时，avatar 会被标记为装饰性内容（`role="presentation"`、`aria-hidden="true"`），屏幕阅读器不会播报。

### 传入非法的 shape 或 size 会怎样？

`shape` 仅接受 `circle` 或 `square`（方形圆角为 `min(12px, size × 0.25)`），其他值会规范回 `circle`。`size` 直接按像素数值使用，不做范围裁剪或回退，请确保传入有效的正数。
