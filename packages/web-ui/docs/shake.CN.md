# Shake

[English](./shake.md) | 简体中文

从 `@greypan/web-ui` 直接导入的命令式 `shake()` 函数，用于短暂抖动单个元素或整个页面以提示禁止操作或需要优先处理。

## 示例

### 整个页面

无参调用 `shake()` 抖动整个页面（含 `position: fixed` 内容），已打开的 dialog 或 drawer 不受影响。

```tsx
import { shake } from '@greypan/web-ui'

export default function Demo() {
  return <web-ui-button onClick={() => shake()}>震整页</web-ui-button>
}
```

```vue
<template>
  <web-ui-button @click="shake()">震整页</web-ui-button>
</template>

<script setup lang="ts">
import { shake } from '@greypan/web-ui'
</script>
```

### 单个元素

传入 `target` 仅抖动指定元素，页面其余部分保持静止。

```tsx
import { shake } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const cardRef = useRef<HTMLDivElement>(null)

  return (
    <>
      <web-ui-button
        onClick={() => {
          if (cardRef.current) shake({ target: cardRef.current, xDistance: 18 })
        }}
      >
        只震这张卡片
      </web-ui-button>
      <div
        ref={cardRef}
        className="mt-3 w-64 rounded-xl border border-(--wui-color-border) bg-(--wui-color-surface) p-3 text-sm"
      >
        没有填完的字段还在这块里。
      </div>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="shakeCard">只震这张卡片</web-ui-button>
  <div ref="card" class="mt-3 w-64 rounded-xl border border-(--wui-color-border) bg-(--wui-color-surface) p-3 text-sm">
    没有填完的字段还在这块里。
  </div>
</template>

<script setup lang="ts">
import { shake } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const card = useTemplateRef<HTMLDivElement>('card')

function shakeCard() {
  if (card.value) shake({ target: card.value, xDistance: 18 })
}
</script>
```

### 振幅与时长

通过选项 `xDistance`、`yDistance`、`duration` 或 CSS 自定义属性调整横向/纵向振幅与总时长。

```tsx
import { shake } from '@greypan/web-ui'

export default function Demo() {
  return (
    <>
      <web-ui-button onClick={() => shake({ xDistance: 28, duration: 640 })}>摆得更大更慢</web-ui-button>
      <web-ui-button onClick={() => shake({ xDistance: 12, yDistance: 0 })}>仅横向振动</web-ui-button>
      <web-ui-button onClick={() => shake({ xDistance: 0, yDistance: 12 })}>仅纵向振动</web-ui-button>
      <web-ui-button onClick={() => shake({ xDistance: 0, yDistance: 0 })}>两轴都是 0：什么都不发生</web-ui-button>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="shake({ xDistance: 28, duration: 640 })">摆得更大更慢</web-ui-button>
  <web-ui-button @click="shake({ xDistance: 12, yDistance: 0 })">仅横向振动</web-ui-button>
  <web-ui-button @click="shake({ xDistance: 0, yDistance: 12 })">仅纵向振动</web-ui-button>
  <web-ui-button @click="shake({ xDistance: 0, yDistance: 0 })">两轴都是 0：什么都不发生</web-ui-button>
</template>

<script setup lang="ts">
import { shake } from '@greypan/web-ui'
</script>
```

## API

### 选项

`shake(input?)` 的 `input` 可以是一个 `HTMLElement`（等价于只传 `target`）、一个选项对象，或省略。

| 名称        | 说明                                                                                | 类型          | 默认值                     |
| ----------- | ----------------------------------------------------------------------------------- | ------------- | -------------------------- |
| `target`    | 位移目标。省略时震整页。                                                            | `HTMLElement` | `document.documentElement` |
| `xDistance` | 横向首摆幅度（px），即横轴上实际摆出的最大位移。省略时读 `--wui-shake-x-distance`。 | `number`      | `12`                       |
| `yDistance` | 纵向幅度（px），与横向同相位。省略时读 `--wui-shake-y-distance`；默认与横向同值。   | `number`      | `12`                       |
| `duration`  | 整段时长（ms）。省略时读目标计算样式上的 `--wui-shake-duration`。                   | `number`      | `420`                      |

### 行为说明

两个幅度 token 接受视口单位与 `calc()`；百分号不生效，写了会使用默认幅度。时长接受 `420ms` 与 `0.42s` 两种写法。

减少动效（系统 `prefers-reduced-motion`，或所在 `web-ui-theme` 的 `motion` 模式）下不产生任何位移，也不留下状态。指定 `target` 时按它最近的主题范围判定；震整页时按页面根主题的模式判定。

### CSS 自定义属性

| 名称                     | 说明                                                                            | 默认值  |
| ------------------------ | ------------------------------------------------------------------------------- | ------- |
| `--wui-shake-x-distance` | 横向幅度，即横轴上实际摆出的最大位移；可写视口单位与 `calc()`，不可写百分号。   | `12px`  |
| `--wui-shake-y-distance` | 纵向幅度，与横向同相位，默认与横向同值；同样收视口单位与 `calc()`，不收百分号。 | `12px`  |
| `--wui-shake-duration`   | 整段时长，可写 `420ms` 或 `0.42s`；置 `0` 关掉整条效果。                        | `420ms` |

## FAQ

### 重复调用 shake() 或目标已有 transform 时会怎样？

每次调用只在目标上保留一条动画，重复调用会取消上一次并重新开始，不会叠加位移。目标原有的 `transform`（如 `translate(-50%, -50%)`）在抖动过程中与结束后都会完整保留。

### 单轴抖动、0 值与 CSS token 如何生效？

默认两轴均为 `12px` 且同相位，合成为直线斜向摆动；将 `xDistance` 或 `yDistance` 设为 `0` 可仅沿另一轴抖动，两轴均为 `0` 或 `duration` 为 `0` 时不产生动画。通过 CSS token（`--wui-shake-x-distance`、`--wui-shake-y-distance`、`--wui-shake-duration`）配置默认值时，指定 `target` 写在任意祖先上即可，整页抖动需写在 `html` / `:root` 上。
