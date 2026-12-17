# Button Group

[English](./button-group.md) | 简体中文

将相邻的 `<web-ui-button>` 组合在同一块 glass 容器中，自动处理分隔线与水平/垂直排列。

## 示例

### 水平 group

将多个 `<web-ui-button>` 放入 `<web-ui-button-group>`，整组共享 glass 背景并在相邻按钮间显示分隔线。

```tsx
export default function Demo() {
  return (
    <web-ui-button-group>
      <web-ui-button variant="secondary">左</web-ui-button>
      <web-ui-button variant="secondary">中</web-ui-button>
      <web-ui-button variant="secondary">右</web-ui-button>
    </web-ui-button-group>
  )
}
```

```vue
<template>
  <web-ui-button-group>
    <web-ui-button variant="secondary">左</web-ui-button>
    <web-ui-button variant="secondary">中</web-ui-button>
    <web-ui-button variant="secondary">右</web-ui-button>
  </web-ui-button-group>
</template>
```

### 成员内容

成员可以是纯图标、纯文字或带 `prefix`/`suffix` 图标的按钮，统一按 `30px` 高度居中对齐。

```tsx
import { lucideChevronLeft, lucideChevronRight } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-5">
      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">icon-only 成员</span>
        <web-ui-button-group>
          <web-ui-button icon variant="secondary" aria-label="上一页">
            <web-ui-icon icon={lucideChevronLeft}></web-ui-icon>
          </web-ui-button>
          <web-ui-button icon variant="secondary" aria-label="下一页">
            <web-ui-icon icon={lucideChevronRight}></web-ui-icon>
          </web-ui-button>
        </web-ui-button-group>
      </div>

      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">icon 使用 prefix / suffix</span>
        <web-ui-button-group>
          <web-ui-button variant="secondary">
            <web-ui-icon slot="prefix" icon={lucideChevronLeft}></web-ui-icon>
            上一页
          </web-ui-button>
          <web-ui-button variant="secondary">
            下一页
            <web-ui-icon slot="suffix" icon={lucideChevronRight}></web-ui-icon>
          </web-ui-button>
        </web-ui-button-group>
      </div>

      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">文字与 icon 混排</span>
        <web-ui-button-group>
          <web-ui-button icon variant="secondary" aria-label="上一页">
            <web-ui-icon icon={lucideChevronLeft}></web-ui-icon>
          </web-ui-button>
          <web-ui-button variant="secondary">第 1 / 3 页</web-ui-button>
          <web-ui-button icon variant="secondary" aria-label="下一页">
            <web-ui-icon icon={lucideChevronRight}></web-ui-icon>
          </web-ui-button>
        </web-ui-button-group>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-5">
    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">icon-only 成员</span>
      <web-ui-button-group>
        <web-ui-button icon variant="secondary" aria-label="上一页">
          <web-ui-icon :icon="lucideChevronLeft"></web-ui-icon>
        </web-ui-button>
        <web-ui-button icon variant="secondary" aria-label="下一页">
          <web-ui-icon :icon="lucideChevronRight"></web-ui-icon>
        </web-ui-button>
      </web-ui-button-group>
    </div>

    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">icon 使用 prefix / suffix</span>
      <web-ui-button-group>
        <web-ui-button variant="secondary">
          <web-ui-icon slot="prefix" :icon="lucideChevronLeft"></web-ui-icon>
          上一页
        </web-ui-button>
        <web-ui-button variant="secondary">
          下一页
          <web-ui-icon slot="suffix" :icon="lucideChevronRight"></web-ui-icon>
        </web-ui-button>
      </web-ui-button-group>
    </div>

    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">文字与 icon 混排</span>
      <web-ui-button-group>
        <web-ui-button icon variant="secondary" aria-label="上一页">
          <web-ui-icon :icon="lucideChevronLeft"></web-ui-icon>
        </web-ui-button>
        <web-ui-button variant="secondary">第 1 / 3 页</web-ui-button>
        <web-ui-button icon variant="secondary" aria-label="下一页">
          <web-ui-icon :icon="lucideChevronRight"></web-ui-icon>
        </web-ui-button>
      </web-ui-button-group>
    </div>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronLeft, lucideChevronRight } from '@greypan/web-ui/icons'
</script>
```

### 垂直 group

设置 `direction="vertical"` 可将成员改为纵向排列并在成员间绘制水平分隔线。

```tsx
import { lucideMinus, lucidePlus, lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-button-group direction="vertical">
      <web-ui-button icon variant="secondary" aria-label="放大">
        <web-ui-icon icon={lucidePlus}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="secondary" aria-label="缩小">
        <web-ui-icon icon={lucideMinus}></web-ui-icon>
      </web-ui-button>
      <web-ui-button icon variant="secondary" aria-label="搜索">
        <web-ui-icon icon={lucideSearch}></web-ui-icon>
      </web-ui-button>
    </web-ui-button-group>
  )
}
```

```vue
<template>
  <web-ui-button-group direction="vertical">
    <web-ui-button icon variant="secondary" aria-label="放大">
      <web-ui-icon :icon="lucidePlus"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="secondary" aria-label="缩小">
      <web-ui-icon :icon="lucideMinus"></web-ui-icon>
    </web-ui-button>
    <web-ui-button icon variant="secondary" aria-label="搜索">
      <web-ui-icon :icon="lucideSearch"></web-ui-icon>
    </web-ui-button>
  </web-ui-button-group>
</template>

<script setup lang="ts">
import { lucideMinus, lucidePlus, lucideSearch } from '@greypan/web-ui/icons'
</script>
```

### 成员间距

在 `<web-ui-button-group>` 上覆盖 `--wui-space-1` 可同时调整成员间距与容器内边距。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-5">
      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">--wui-space-1：4px（默认）</span>
        <web-ui-button-group>
          <web-ui-button variant="secondary">左</web-ui-button>
          <web-ui-button variant="secondary">中</web-ui-button>
          <web-ui-button variant="secondary">右</web-ui-button>
        </web-ui-button-group>
      </div>

      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">--wui-space-1：12px，分割线不跟随</span>
        <web-ui-button-group className="[--wui-space-1:12px]">
          <web-ui-button variant="secondary">左</web-ui-button>
          <web-ui-button variant="secondary">中</web-ui-button>
          <web-ui-button variant="secondary">右</web-ui-button>
        </web-ui-button-group>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-5">
    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">--wui-space-1：4px（默认）</span>
      <web-ui-button-group>
        <web-ui-button variant="secondary">左</web-ui-button>
        <web-ui-button variant="secondary">中</web-ui-button>
        <web-ui-button variant="secondary">右</web-ui-button>
      </web-ui-button-group>
    </div>

    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">--wui-space-1：12px，分割线不跟随</span>
      <web-ui-button-group class="[--wui-space-1:12px]">
        <web-ui-button variant="secondary">左</web-ui-button>
        <web-ui-button variant="secondary">中</web-ui-button>
        <web-ui-button variant="secondary">右</web-ui-button>
      </web-ui-button-group>
    </div>
  </div>
</template>
```

### 分隔线

通过 `--wui-button-group-divider-length`（默认 `14px`）可控制横排分隔线高度或竖排分隔线宽度。

```tsx
import { lucideMinus, lucidePlus } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-5">
      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">横排：分割线 12px</span>
        <web-ui-button-group className="[--wui-button-group-divider-length:12px]">
          <web-ui-button variant="secondary">左</web-ui-button>
          <web-ui-button variant="secondary">中</web-ui-button>
          <web-ui-button variant="secondary">右</web-ui-button>
        </web-ui-button-group>
      </div>

      <div className="flex flex-col items-start gap-2">
        <span className="text-xs text-(--wui-color-text-secondary)">竖排：同一条变量给的是宽度</span>
        <web-ui-button-group className="[--wui-button-group-divider-length:32px]" direction="vertical">
          <web-ui-button icon variant="secondary" aria-label="放大">
            <web-ui-icon icon={lucidePlus}></web-ui-icon>
          </web-ui-button>
          <web-ui-button icon variant="secondary" aria-label="缩小">
            <web-ui-icon icon={lucideMinus}></web-ui-icon>
          </web-ui-button>
        </web-ui-button-group>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-5">
    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">横排：分割线 12px</span>
      <web-ui-button-group class="[--wui-button-group-divider-length:12px]">
        <web-ui-button variant="secondary">左</web-ui-button>
        <web-ui-button variant="secondary">中</web-ui-button>
        <web-ui-button variant="secondary">右</web-ui-button>
      </web-ui-button-group>
    </div>

    <div class="flex flex-col items-start gap-2">
      <span class="text-xs text-(--wui-color-text-secondary)">竖排：同一条变量给的是宽度</span>
      <web-ui-button-group class="[--wui-button-group-divider-length:32px]" direction="vertical">
        <web-ui-button icon variant="secondary" aria-label="放大">
          <web-ui-icon :icon="lucidePlus"></web-ui-icon>
        </web-ui-button>
        <web-ui-button icon variant="secondary" aria-label="缩小">
          <web-ui-icon :icon="lucideMinus"></web-ui-icon>
        </web-ui-button>
      </web-ui-button-group>
    </div>
  </div>
</template>

<script setup lang="ts">
import { lucideMinus, lucidePlus } from '@greypan/web-ui/icons'
</script>
```

### 成员事件

成员的 `click` 与表单动作会原样冒泡通过 `<web-ui-button-group>`，可在组宿主上使用事件委托统一处理。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [log, setLog] = useState('还没有点击')

  return (
    <form
      className="flex flex-wrap items-center gap-4"
      onSubmit={event => {
        event.preventDefault()
        setLog('外层 form 收到了 submit')
      }}
    >
      <web-ui-input name="note" placeholder="备注"></web-ui-input>
      <web-ui-button-group
        onClick={event => {
          const id = (event.target as HTMLElement).dataset.id
          if (id) setLog(`点了 ${id}`)
        }}
      >
        <web-ui-button variant="secondary" type="submit" data-id="保存">
          保存
        </web-ui-button>
        <web-ui-button variant="secondary" data-id="复制">
          复制
        </web-ui-button>
        <web-ui-button variant="secondary" loading data-id="处理中">
          处理中
        </web-ui-button>
        <web-ui-button variant="danger" disabled data-id="删除">
          删除
        </web-ui-button>
      </web-ui-button-group>
      <output className="text-sm text-(--wui-color-text-secondary)">{log}</output>
    </form>
  )
}
```

```vue
<template>
  <form class="flex flex-wrap items-center gap-4" @submit="onSubmit">
    <web-ui-input name="note" placeholder="备注"></web-ui-input>
    <web-ui-button-group @click="onGroupClick">
      <web-ui-button variant="secondary" type="submit" data-id="保存">保存</web-ui-button>
      <web-ui-button variant="secondary" data-id="复制">复制</web-ui-button>
      <web-ui-button variant="secondary" loading data-id="处理中">处理中</web-ui-button>
      <web-ui-button variant="danger" disabled data-id="删除">删除</web-ui-button>
    </web-ui-button-group>
    <output class="text-sm text-(--wui-color-text-secondary)">{{ log }}</output>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const log = ref('还没有点击')

function onGroupClick(event: MouseEvent) {
  const id = (event.target as HTMLElement).dataset.id
  if (id) log.value = `点了 ${id}`
}

function onSubmit(event: Event) {
  event.preventDefault()
  log.value = '外层 form 收到了 submit'
}
</script>
```

## API

### 属性

| 名称        | 说明             | 类型                         | 默认值         |
| ----------- | ---------------- | ---------------------------- | -------------- |
| `direction` | 成员的排列方向。 | `'horizontal' \| 'vertical'` | `'horizontal'` |

### Slot

| 名称      | 说明                                                |
| --------- | --------------------------------------------------- |
| `default` | 组内的 `<web-ui-button>` 成员；其他节点也照常投影。 |

### CSS 自定义属性

| 名称                                | 说明                                                             | 默认值 |
| ----------------------------------- | ---------------------------------------------------------------- | ------ |
| `--wui-button-group-divider-length` | 相邻成员之间分割线的长边；短边恒为 1px，横排给高度、竖排给宽度。 | `14px` |

## FAQ

### 为什么成员的 size 不生效，组内推荐使用哪些 variant？

在 `<web-ui-button-group>` 内，所有成员高度统一为 `30px`（外层容器高 `36px`，取自 `--wui-control-size`），成员自身设置的 `size` 会被忽略。同时成员背景变为透明并共享悬停/按下状态层：`secondary`、`ghost` 与 `glass` 外观一致，`danger` 保留红字，而 `primary` 只剩白字在浅色 glass 上可读性极差，因此组内建议使用 `secondary`、`ghost` 或 `danger`。

### 如何禁用整组按钮，或统一监听成员点击事件？

`<web-ui-button-group>` 不管理选中态或 `disabled` 状态；如需整组禁用，可将组件放入 `<fieldset disabled>` 中，或逐个在成员上设置 `disabled`。成员的 `click` 事件会原样冒泡出组宿主且 `event.target` 指向被点击的 `<web-ui-button>`，可直接在组上绑定一次点击监听并配合 `data-*` 区分成员。

### 为什么修改 --wui-space-1 后分割线会偏移？

成员间距与容器内边距共用 `--wui-space-1`（默认 `4px`），覆盖时需写在 `<web-ui-button-group>` 自身或 `<web-ui-theme>` 内部。由于分隔线位置不随 `--wui-space-1` 联动，调大间距后分隔线会偏向左侧（或上方）按钮。

### 放入非 web-ui-button 节点或非法 direction 值会怎样？

非 `<web-ui-button>` 节点仍会正常投影，但不参与分隔线和末位判定（成员增删或重排时会自动重算）。`direction` 传入 `horizontal` 或 `vertical` 之外的值时会回退到 `horizontal`。
