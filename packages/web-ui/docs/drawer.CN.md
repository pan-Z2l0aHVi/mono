# Drawer

[English](./drawer.md) | 简体中文

基于原生 `<dialog>` 的侧边抽屉，支持四方向滑入、嵌套或同级叠放、拖拽关闭、拖拽全屏与页面位移。

## 示例

### 基础用法

通过 `placement` 指定滑入方向，在未提供 `header` 插槽时用 `heading` 显示标题。

```tsx
import { useState } from 'react'

type Placement = 'right' | 'left' | 'top' | 'bottom'

const placements: { label: string; value: Placement }[] = [
  { label: '右侧', value: 'right' },
  { label: '左侧', value: 'left' },
  { label: '顶部', value: 'top' },
  { label: '底部', value: 'bottom' }
]

const labels: Record<Placement, string> = {
  right: '右侧',
  left: '左侧',
  top: '顶部',
  bottom: '底部'
}

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<Placement>('right')

  function openFrom(next: Placement) {
    setPlacement(next)
    setOpen(true)
  }

  return (
    <>
      <div className="flex flex-wrap gap-3">
        {placements.map(item => (
          <web-ui-button key={item.value} onClick={() => openFrom(item.value)}>
            {item.label}
          </web-ui-button>
        ))}
      </div>

      <web-ui-drawer
        open={open}
        placement={placement}
        heading="设置"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p>从{labels[placement]}滑入。按 Escape 或点击遮罩关闭。</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-3">
    <web-ui-button v-for="item in placements" :key="item.value" @click="openFrom(item.value)">
      {{ item.label }}
    </web-ui-button>
  </div>

  <web-ui-drawer :open="open" :placement="placement" heading="设置" @open-change="open = $event.detail.open">
    <p>从{{ labels[placement] }}滑入。按 Escape 或点击遮罩关闭。</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

type Placement = 'right' | 'left' | 'top' | 'bottom'

const placements: { label: string; value: Placement }[] = [
  { label: '右侧', value: 'right' },
  { label: '左侧', value: 'left' },
  { label: '顶部', value: 'top' },
  { label: '底部', value: 'bottom' }
]

const labels: Record<Placement, string> = {
  right: '右侧',
  left: '左侧',
  top: '顶部',
  bottom: '底部'
}

const open = ref(false)
const placement = ref<Placement>('right')

function openFrom(next: Placement) {
  placement.value = next
  open.value = true
}
</script>
```

### 命令式调用

不绑定 `open` 时，可通过元素实例的 `show()` / `close()` 命令式控制开合。

```tsx
import type { WebUiDrawer } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const drawer = useRef<WebUiDrawer>(null)

  return (
    <>
      <web-ui-button onClick={() => drawer.current?.show()}>打开 drawer</web-ui-button>

      <web-ui-drawer ref={drawer} heading="命令式 drawer" closable>
        <p>由 show() 打开；右上角关闭按钮、Escape 与遮罩都会关闭它。</p>
        <web-ui-button slot="footer" variant="secondary" full onClick={() => drawer.current?.close()}>
          调用 close()
        </web-ui-button>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="drawer?.show()">打开 drawer</web-ui-button>

  <web-ui-drawer ref="drawer" heading="命令式 drawer" closable>
    <p>由 show() 打开；右上角关闭按钮、Escape 与遮罩都会关闭它。</p>
    <web-ui-button slot="footer" variant="secondary" full @click="drawer?.close()">调用 close()</web-ui-button>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import type { WebUiDrawer } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const drawer = useTemplateRef<WebUiDrawer>('drawer')
</script>
```

### 自定义尺寸

左右方向通过 `--wui-drawer-width`、上下方向通过 `--wui-drawer-height` 自定义尺寸。

```tsx
import type { CSSProperties } from 'react'
import { useState } from 'react'

type Placement = 'right' | 'left' | 'top' | 'bottom'

const sizes: { label: string; placement: Placement; size: string }[] = [
  { label: '右侧 400px', placement: 'right', size: '400px' },
  { label: '左侧 260px', placement: 'left', size: '260px' },
  { label: '顶部 400px', placement: 'top', size: '400px' },
  { label: '底部 160px', placement: 'bottom', size: '160px' }
]

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState(sizes[0])

  const vertical = current.placement === 'top' || current.placement === 'bottom'

  return (
    <>
      <div className="flex flex-wrap gap-3">
        {sizes.map(item => (
          <web-ui-button
            key={item.label}
            onClick={() => {
              setCurrent(item)
              setOpen(true)
            }}
          >
            {item.label}
          </web-ui-button>
        ))}
      </div>

      <web-ui-drawer
        open={open}
        placement={current.placement}
        heading={current.label}
        onopen-change={event => setOpen(event.detail.open)}
        style={
          {
            '--wui-drawer-width': vertical ? undefined : current.size,
            '--wui-drawer-height': vertical ? current.size : undefined
          } as CSSProperties
        }
      >
        <p>当前尺寸：{current.size}</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-3">
    <web-ui-button v-for="item in sizes" :key="item.label" @click="openWith(item)">
      {{ item.label }}
    </web-ui-button>
  </div>

  <web-ui-drawer
    :open="open"
    :placement="current.placement"
    :heading="current.label"
    :style="{
      '--wui-drawer-width': vertical ? undefined : current.size,
      '--wui-drawer-height': vertical ? current.size : undefined
    }"
    @open-change="open = $event.detail.open"
  >
    <p>当前尺寸：{{ current.size }}</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

type Placement = 'right' | 'left' | 'top' | 'bottom'

const sizes: { label: string; placement: Placement; size: string }[] = [
  { label: '右侧 400px', placement: 'right', size: '400px' },
  { label: '左侧 260px', placement: 'left', size: '260px' },
  { label: '顶部 400px', placement: 'top', size: '400px' },
  { label: '底部 160px', placement: 'bottom', size: '160px' }
]

const open = ref(false)
const current = ref(sizes[0])
const vertical = computed(() => current.value.placement === 'top' || current.value.placement === 'bottom')

function openWith(item: (typeof sizes)[number]) {
  current.value = item
  open.value = true
}
</script>
```

### Header

使用 `header` 插槽替换内置标题区，同时省略 `heading` 与 `header` 时不渲染标题区。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [customHeader, setCustomHeader] = useState(false)
  const [noHeader, setNoHeader] = useState(false)

  return (
    <>
      <div className="flex flex-wrap gap-3">
        <web-ui-button onClick={() => setCustomHeader(true)}>自定义 header</web-ui-button>
        <web-ui-button onClick={() => setNoHeader(true)}>不渲染 header</web-ui-button>
      </div>

      <web-ui-drawer open={customHeader} closable onopen-change={event => setCustomHeader(event.detail.open)}>
        <div slot="header" className="flex items-baseline gap-2 px-5 py-4">
          <strong className="text-lg">账户设置</strong>
          <span className="text-xs text-(--wui-color-text-secondary)">已保存</span>
        </div>
        <p>header 插槽的内容完全由调用方决定，关闭按钮仍由组件提供。</p>
      </web-ui-drawer>

      <web-ui-drawer open={noHeader} onopen-change={event => setNoHeader(event.detail.open)}>
        <p>没有 heading，也没有标题栏插槽，标题区不会占位。</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-3">
    <web-ui-button @click="customHeader = true">自定义 header</web-ui-button>
    <web-ui-button @click="noHeader = true">不渲染 header</web-ui-button>
  </div>

  <web-ui-drawer :open="customHeader" closable @open-change="customHeader = $event.detail.open">
    <div slot="header" class="flex items-baseline gap-2 px-5 py-4">
      <strong class="text-lg">账户设置</strong>
      <span class="text-xs text-(--wui-color-text-secondary)">已保存</span>
    </div>
    <p>header 插槽的内容完全由调用方决定，关闭按钮仍由组件提供。</p>
  </web-ui-drawer>

  <web-ui-drawer :open="noHeader" @open-change="noHeader = $event.detail.open">
    <p>没有 heading，也没有标题栏插槽，标题区不会占位。</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const customHeader = ref(false)
const noHeader = ref(false)
</script>
```

### 关闭按钮

开启 `closable` 在头部右上角显示固定不随正文滚动的关闭按钮。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [closable, setClosable] = useState(true)

  return (
    <>
      <div className="flex items-center gap-3">
        <web-ui-button onClick={() => setOpen(true)}>打开 drawer</web-ui-button>
        <web-ui-checkbox checked={closable} onChange={event => setClosable(event.currentTarget.checked)}>
          显示关闭按钮
        </web-ui-checkbox>
      </div>

      <web-ui-drawer
        open={open}
        heading="关闭按钮"
        closable={closable}
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p>关闭按钮由 closable 控制；关闭后可以重新勾选再打开对比。</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <div class="flex items-center gap-3">
    <web-ui-button @click="open = true">打开 drawer</web-ui-button>
    <web-ui-checkbox :checked="closable" @change="closable = $event.target.checked"> 显示关闭按钮 </web-ui-checkbox>
  </div>

  <web-ui-drawer :open="open" heading="关闭按钮" :closable="closable" @open-change="open = $event.detail.open">
    <p>关闭按钮由 closable 控制；关闭后可以重新勾选再打开对比。</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
const closable = ref(true)
</script>
```

### Footer 操作

通过 `footer` 插槽在抽屉底部固定操作区，正文滚动时保持可见。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>编辑资料</web-ui-button>

      <web-ui-drawer open={open} heading="编辑资料" onopen-change={event => setOpen(event.detail.open)}>
        <div className="flex flex-col gap-3">
          {Array.from({ length: 12 }, (_, index) => (
            <p key={index} className="m-0">
              第 {index + 1} 行内容，用来演示正文滚动。
            </p>
          ))}
        </div>

        <div slot="footer" className="flex gap-3">
          <web-ui-button variant="secondary" full onClick={() => setOpen(false)}>
            取消
          </web-ui-button>
          <web-ui-button full onClick={() => setOpen(false)}>
            保存
          </web-ui-button>
        </div>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">编辑资料</web-ui-button>

  <web-ui-drawer :open="open" heading="编辑资料" @open-change="open = $event.detail.open">
    <div class="flex flex-col gap-3">
      <p v-for="index in 12" :key="index" class="m-0">第 {{ index }} 行内容，用来演示正文滚动。</p>
    </div>

    <div slot="footer" class="flex gap-3">
      <web-ui-button variant="secondary" full @click="open = false">取消</web-ui-button>
      <web-ui-button full @click="open = false">保存</web-ui-button>
    </div>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### 滚动锁定

设置 `no-scroll-lock` 在抽屉打开期间保留背景页面滚动。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>打开（不锁定滚动）</web-ui-button>

      <web-ui-drawer
        open={open}
        noScrollLock
        heading="背景仍可滚动"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p>打开后试着滚动背景页面：no-scroll-lock 不会改写页面滚动。</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">打开（不锁定滚动）</web-ui-button>

  <web-ui-drawer :open="open" no-scroll-lock heading="背景仍可滚动" @open-change="open = $event.detail.open">
    <p>打开后试着滚动背景页面：no-scroll-lock 不会改写页面滚动。</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### 页面位移

开启 `page-shift` 在抽屉打开时将背景页面朝进场方向平稳推移。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>打开（页面偏移）</web-ui-button>

      <web-ui-drawer
        open={open}
        pageShift
        heading="页面随 drawer 偏移"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p>打开时背景整页偏移一段距离，关闭后回到原位；拖拽这块面板时页面停在原地。</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">打开（页面偏移）</web-ui-button>

  <web-ui-drawer :open="open" page-shift heading="页面随 drawer 偏移" @open-change="open = $event.detail.open">
    <p>打开时背景整页偏移一段距离，关闭后回到原位；拖拽这块面板时页面停在原地。</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### 嵌套页面位移

多层嵌套开启 `page-shift` 时，每层按打开顺序递减叠加偏移，关闭任意层后其余层重新计算。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [openLayers, setOpenLayers] = useState([false, false, false, false])
  const setLayer = (index: number, open: boolean) =>
    setOpenLayers(previous => previous.map((value, i) => (i === index ? open : value)))

  return (
    <>
      <web-ui-button onClick={() => setLayer(0, true)}>打开第 1 层</web-ui-button>

      <web-ui-drawer
        open={openLayers[0]}
        pageShift
        heading="第 1 层"
        onopen-change={event => {
          if (event.target === event.currentTarget) setLayer(0, event.detail.open)
        }}
      >
        <p>第 1 层偏移最多，后面每层递减。</p>
        <web-ui-button slot="footer" variant="secondary" full onClick={() => setLayer(1, true)}>
          打开第 2 层
        </web-ui-button>

        <web-ui-drawer
          open={openLayers[1]}
          pageShift
          heading="第 2 层"
          onopen-change={event => {
            if (event.target === event.currentTarget) setLayer(1, event.detail.open)
          }}
        >
          <p>每层各贡献一段偏移量，关闭中间层后它后面的层重新排名。</p>
          <web-ui-button slot="footer" variant="secondary" full onClick={() => setLayer(2, true)}>
            打开第 3 层
          </web-ui-button>

          <web-ui-drawer
            open={openLayers[2]}
            pageShift
            heading="第 3 层"
            onopen-change={event => {
              if (event.target === event.currentTarget) setLayer(2, event.detail.open)
            }}
          >
            <p>第 3 层偏移的距离更小；层数再多，页面外移也会很快趋于稳定。</p>
            <web-ui-button slot="footer" variant="secondary" full onClick={() => setLayer(3, true)}>
              打开第 4 层
            </web-ui-button>

            <web-ui-drawer
              open={openLayers[3]}
              pageShift
              heading="第 4 层"
              onopen-change={event => {
                if (event.target === event.currentTarget) setLayer(3, event.detail.open)
              }}
            >
              <p>第 4 层偏移的距离最小。</p>
            </web-ui-drawer>
          </web-ui-drawer>
        </web-ui-drawer>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="setLayer(0, true)">打开第 1 层</web-ui-button>

  <web-ui-drawer
    :open="openLayers[0]"
    page-shift
    heading="第 1 层"
    @open-change="event => event.target === event.currentTarget && setLayer(0, event.detail.open)"
  >
    <p>第 1 层偏移最多，后面每层递减。</p>
    <web-ui-button slot="footer" variant="secondary" full @click="setLayer(1, true)">打开第 2 层</web-ui-button>

    <web-ui-drawer
      :open="openLayers[1]"
      page-shift
      heading="第 2 层"
      @open-change="event => event.target === event.currentTarget && setLayer(1, event.detail.open)"
    >
      <p>每层各贡献一段偏移量，关闭中间层后它后面的层重新排名。</p>
      <web-ui-button slot="footer" variant="secondary" full @click="setLayer(2, true)">打开第 3 层</web-ui-button>

      <web-ui-drawer
        :open="openLayers[2]"
        page-shift
        heading="第 3 层"
        @open-change="event => event.target === event.currentTarget && setLayer(2, event.detail.open)"
      >
        <p>第 3 层偏移的距离更小；层数再多，页面外移也会很快趋于稳定。</p>
        <web-ui-button slot="footer" variant="secondary" full @click="setLayer(3, true)">打开第 4 层</web-ui-button>

        <web-ui-drawer
          :open="openLayers[3]"
          page-shift
          heading="第 4 层"
          @open-change="event => event.target === event.currentTarget && setLayer(3, event.detail.open)"
        >
          <p>第 4 层偏移的距离最小。</p>
        </web-ui-drawer>
      </web-ui-drawer>
    </web-ui-drawer>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const openLayers = ref([false, false, false, false])
const setLayer = (index: number, open: boolean) => {
  openLayers.value[index] = open
}
</script>
```

### 同级页面位移

同级 DOM 节点的 drawer 开启 `page-shift` 时，同样按打开顺序自动叠放并累加页面偏移。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [first, setFirst] = useState(false)
  const [second, setSecond] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setFirst(true)}>打开第 1 层</web-ui-button>

      <web-ui-drawer open={first} pageShift heading="第 1 层" onopen-change={event => setFirst(event.detail.open)}>
        <p>同级 drawer 也按打开先后自动嵌套：先打开的偏移最多，后打开的偏移更少。</p>
        <web-ui-button slot="footer" variant="secondary" full onClick={() => setSecond(true)}>
          打开同级第 2 层
        </web-ui-button>
      </web-ui-drawer>

      <web-ui-drawer open={second} pageShift heading="第 2 层" onopen-change={event => setSecond(event.detail.open)}>
        <p>这一层与上一层是兄弟节点，视觉上仍退后一层、页面继续偏移；关闭它，页面回落到前一层的位置。</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="first = true">打开第 1 层</web-ui-button>

  <web-ui-drawer :open="first" page-shift heading="第 1 层" @open-change="first = $event.detail.open">
    <p>同级 drawer 也按打开先后自动嵌套：先打开的偏移最多，后打开的偏移更少。</p>
    <web-ui-button slot="footer" variant="secondary" full @click="second = true">打开同级第 2 层</web-ui-button>
  </web-ui-drawer>

  <web-ui-drawer :open="second" page-shift heading="第 2 层" @open-change="second = $event.detail.open">
    <p>这一层与上一层是兄弟节点，视觉上仍退后一层、页面继续偏移；关闭它，页面回落到前一层的位置。</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const first = ref(false)
const second = ref(false)
</script>
```

### 点击遮罩

设置 `no-backdrop-close` 禁止点击遮罩关闭，保留关闭按钮、页脚操作与 Escape 退出。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>打开（点遮罩不关闭）</web-ui-button>

      <web-ui-drawer
        open={open}
        noBackdropClose
        heading="点遮罩不关闭"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p>点击遮罩不会关闭；用底部按钮或 Escape 退出。</p>
        <web-ui-button slot="footer" variant="secondary" full onClick={() => setOpen(false)}>
          关闭
        </web-ui-button>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">打开（点遮罩不关闭）</web-ui-button>

  <web-ui-drawer :open="open" no-backdrop-close heading="点遮罩不关闭" @open-change="open = $event.detail.open">
    <p>点击遮罩不会关闭；用底部按钮或 Escape 退出。</p>
    <web-ui-button slot="footer" variant="secondary" full @click="open = false">关闭</web-ui-button>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### 受控关闭

开启 `controlled` 后，关闭手势只派发 `open-change(false)`，由调用方回写 `open` 决定是否真正关闭。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  const [rejected, setRejected] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>打开受控 drawer</web-ui-button>

      <web-ui-drawer
        open={open}
        controlled
        heading="受控关闭"
        onopen-change={event => {
          if (event.detail.open) {
            setRejected(false)
            setOpen(true)
            return
          }
          // 不回写 open：drawer 会弹回打开位，调用方因此可以拒绝这次关闭。
          setRejected(true)
        }}
      >
        <p>按 Escape、点遮罩或关闭按钮只会发出关闭请求。</p>
        {rejected ? <p className="text-(--wui-color-danger)">已拒绝关闭请求；请先确认。</p> : null}
        <web-ui-button
          slot="footer"
          variant="secondary"
          full
          onClick={() => {
            setRejected(false)
            setOpen(false)
          }}
        >
          确认关闭
        </web-ui-button>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">打开受控 drawer</web-ui-button>

  <web-ui-drawer :open="open" controlled heading="受控关闭" @open-change="onOpenChange">
    <p>按 Escape、点遮罩或关闭按钮只会发出关闭请求。</p>
    <p v-if="rejected" class="text-(--wui-color-danger)">已拒绝关闭请求；请先确认。</p>
    <web-ui-button slot="footer" variant="secondary" full @click="close">确认关闭</web-ui-button>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
const rejected = ref(false)

function onOpenChange(event: CustomEvent<{ open: boolean }>) {
  if (event.detail.open) {
    rejected.value = false
    open.value = true
    return
  }
  // 不回写 open：drawer 会弹回打开位，调用方因此可以拒绝这次关闭。
  rejected.value = true
}

function close() {
  rejected.value = false
  open.value = false
}
</script>
```

### 无界面模式

使用 `headless` 仅保留 overlay 行为并自行绘制内容样式，同时需提供 `aria-dialog-label`。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>打开 headless drawer</web-ui-button>

      <web-ui-drawer
        open={open}
        placement="left"
        headless
        ref={element => {
          if (element) element.ariaDialogLabel = '自定义面板'
        }}
        onopen-change={event => setOpen(event.detail.open)}
      >
        <div className="box-border h-full w-[min(320px,100vw)] rounded-r-2xl bg-(--wui-color-surface-overlay) p-6 text-(--wui-color-text)">
          <h2 className="m-0 mb-2 text-xl">自定义面板</h2>
          <p className="m-0 text-(--wui-color-text-secondary)">
            headless 只提供 overlay 行为；内容、背景与圆角都由这里决定。
          </p>
        </div>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">打开 headless drawer</web-ui-button>

  <web-ui-drawer
    :open="open"
    placement="left"
    headless
    aria-dialog-label="自定义面板"
    @open-change="open = $event.detail.open"
  >
    <div
      class="box-border h-full w-[min(320px,100vw)] rounded-r-2xl bg-(--wui-color-surface-overlay) p-6 text-(--wui-color-text)"
    >
      <h2 class="m-0 mb-2 text-xl">自定义面板</h2>
      <p class="m-0 text-(--wui-color-text-secondary)">headless 只提供 overlay 行为；内容、背景与圆角都由这里决定。</p>
    </div>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### 拖拽关闭

组合使用 `draggable`、`drag-handle-only` 与 `fullable`，支持拖拽关闭、仅限拖拽条触发与拖拽全屏。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [rightOpen, setRightOpen] = useState(false)
  const [bottomOpen, setBottomOpen] = useState(false)
  const [fullOpen, setFullOpen] = useState(false)
  const [handleOnlyOpen, setHandleOnlyOpen] = useState(false)

  return (
    <>
      <div className="flex flex-wrap gap-3">
        <web-ui-button onClick={() => setRightOpen(true)}>右侧拖拽关闭</web-ui-button>
        <web-ui-button onClick={() => setBottomOpen(true)}>底部拖拽关闭</web-ui-button>
        <web-ui-button onClick={() => setFullOpen(true)}>右侧拖拽全屏</web-ui-button>
        <web-ui-button onClick={() => setHandleOnlyOpen(true)}>仅拖拽条可拖</web-ui-button>
      </div>

      <web-ui-drawer
        open={rightOpen}
        draggable
        heading="向右拖拽关闭"
        onopen-change={event => setRightOpen(event.detail.open)}
      >
        <p>按住左缘的灰色胶囊，向右拖过阈值或快速甩动即可关闭。</p>
      </web-ui-drawer>

      <web-ui-drawer
        open={bottomOpen}
        placement="bottom"
        draggable
        heading="向下拖拽关闭"
        onopen-change={event => setBottomOpen(event.detail.open)}
      >
        <p>按住上缘的灰色胶囊，向下拖过阈值或快速甩动即可关闭。</p>
      </web-ui-drawer>

      <web-ui-drawer
        open={fullOpen}
        draggable
        fullable
        heading="向右拖拽全屏"
        onopen-change={event => setFullOpen(event.detail.open)}
      >
        <p>
          按住左缘的灰色胶囊向外（向左）拖过一段行程即吸附全屏；往回拉过恢复阈值会先恢复原尺寸，并让本次手势停在原尺寸。松手后重新拖过阈值或快速内甩才会关闭。
        </p>
      </web-ui-drawer>

      <web-ui-drawer
        open={handleOnlyOpen}
        draggable
        drag-handle-only
        heading="仅拖拽条可拖"
        onopen-change={event => setHandleOnlyOpen(event.detail.open)}
      >
        <p>仅左缘灰色胶囊附近响应拖拽，内缘其余位置保持透传，不会遮挡贴边控件。</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-3">
    <web-ui-button @click="rightOpen = true">右侧拖拽关闭</web-ui-button>
    <web-ui-button @click="bottomOpen = true">底部拖拽关闭</web-ui-button>
    <web-ui-button @click="fullOpen = true">右侧拖拽全屏</web-ui-button>
    <web-ui-button @click="handleOnlyOpen = true">仅拖拽条可拖</web-ui-button>
  </div>

  <web-ui-drawer :open="rightOpen" draggable heading="向右拖拽关闭" @open-change="rightOpen = $event.detail.open">
    <p>按住左缘的灰色胶囊，向右拖过阈值或快速甩动即可关闭。</p>
  </web-ui-drawer>

  <web-ui-drawer
    :open="bottomOpen"
    placement="bottom"
    draggable
    heading="向下拖拽关闭"
    @open-change="bottomOpen = $event.detail.open"
  >
    <p>按住上缘的灰色胶囊，向下拖过阈值或快速甩动即可关闭。</p>
  </web-ui-drawer>

  <web-ui-drawer
    :open="fullOpen"
    draggable
    fullable
    heading="向右拖拽全屏"
    @open-change="fullOpen = $event.detail.open"
  >
    <p>
      按住左缘的灰色胶囊向外（向左）拖过一段行程即吸附全屏；往回拉过恢复阈值会先恢复原尺寸，并让本次手势停在原尺寸。松手后重新拖过阈值或快速内甩才会关闭。
    </p>
  </web-ui-drawer>

  <web-ui-drawer
    :open="handleOnlyOpen"
    draggable
    drag-handle-only
    heading="仅拖拽条可拖"
    @open-change="handleOnlyOpen = $event.detail.open"
  >
    <p>仅左缘灰色胶囊附近响应拖拽，内缘其余位置保持透传，不会遮挡贴边控件。</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const rightOpen = ref(false)
const bottomOpen = ref(false)
const fullOpen = ref(false)
const handleOnlyOpen = ref(false)
</script>
```

### 嵌套叠放

声明式嵌套的 drawer 会自动退缩叠放，不同宽度或同时开启 `draggable` / `fullable` 时也能自动补偿位置。

```tsx
import type { CSSProperties } from 'react'
import { useState } from 'react'

const titles = ['概览', '详情', '设置', '确认']
const widths = ['300px', '280px', '240px', '320px']

export default function Demo() {
  const [levels, setLevels] = useState([false, false, false, false])

  function openLevel(index: number) {
    setLevels(current => current.map((value, i) => (i < index ? value : i === index)))
  }

  function closeLevel(index: number) {
    setLevels(current => current.map((value, i) => (i < index ? value : false)))
  }

  return (
    <>
      <web-ui-button onClick={() => openLevel(0)}>打开四层嵌套</web-ui-button>

      <web-ui-drawer
        open={levels[0]}
        heading={`${titles[0]} (300px)`}
        closable
        draggable
        fullable
        style={{ '--wui-drawer-width': widths[0] } as CSSProperties}
        onopen-change={event => {
          if (event.target === event.currentTarget && !event.detail.open) closeLevel(0)
        }}
      >
        <p>第 1 层（可拖拽 / 可全屏）。打开下一层后，这一层会缩放并向左让出边缘。</p>
        <web-ui-button slot="footer" variant="secondary" full onClick={() => openLevel(1)}>
          打开第 2 层
        </web-ui-button>

        <web-ui-drawer
          open={levels[1]}
          heading={`${titles[1]} (280px)`}
          closable
          draggable
          fullable
          style={{ '--wui-drawer-width': widths[1] } as CSSProperties}
          onopen-change={event => {
            if (event.target === event.currentTarget && !event.detail.open) closeLevel(1)
          }}
        >
          <p>第 2 层（可拖拽 / 可全屏）。层宽与上层不同，堆叠位置会自动补偿。</p>
          <web-ui-button slot="footer" variant="secondary" full onClick={() => openLevel(2)}>
            打开第 3 层
          </web-ui-button>

          <web-ui-drawer
            open={levels[2]}
            heading={`${titles[2]} (240px)`}
            closable
            draggable
            fullable
            style={{ '--wui-drawer-width': widths[2] } as CSSProperties}
            onopen-change={event => {
              if (event.target === event.currentTarget && !event.detail.open) closeLevel(2)
            }}
          >
            <p>第 3 层（可拖拽 / 可全屏）。窄层上面再叠宽层时，左缘仍保持可见。</p>
            <web-ui-button slot="footer" variant="secondary" full onClick={() => openLevel(3)}>
              打开第 4 层
            </web-ui-button>

            <web-ui-drawer
              open={levels[3]}
              heading={`${titles[3]} (320px, 顶层)`}
              closable
              draggable
              fullable
              style={{ '--wui-drawer-width': widths[3] } as CSSProperties}
              onopen-change={event => {
                if (event.target === event.currentTarget && !event.detail.open) closeLevel(3)
              }}
            >
              <p>第 4 层，顶层（可拖拽 / 可全屏）。关闭后逐层恢复原尺寸。</p>
            </web-ui-drawer>
          </web-ui-drawer>
        </web-ui-drawer>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="openLevel(0)">打开四层嵌套</web-ui-button>

  <web-ui-drawer
    :open="levels[0]"
    :heading="`${titles[0]} (300px)`"
    closable
    draggable
    fullable
    :style="{ '--wui-drawer-width': widths[0] }"
    @open-change="event => event.target === event.currentTarget && !event.detail.open && closeLevel(0)"
  >
    <p>第 1 层（可拖拽 / 可全屏）。打开下一层后，这一层会缩放并向左让出边缘。</p>
    <web-ui-button slot="footer" variant="secondary" full @click="openLevel(1)">打开第 2 层</web-ui-button>

    <web-ui-drawer
      :open="levels[1]"
      :heading="`${titles[1]} (280px)`"
      closable
      draggable
      fullable
      :style="{ '--wui-drawer-width': widths[1] }"
      @open-change="event => event.target === event.currentTarget && !event.detail.open && closeLevel(1)"
    >
      <p>第 2 层（可拖拽 / 可全屏）。层宽与上层不同，堆叠位置会自动补偿。</p>
      <web-ui-button slot="footer" variant="secondary" full @click="openLevel(2)">打开第 3 层</web-ui-button>

      <web-ui-drawer
        :open="levels[2]"
        :heading="`${titles[2]} (240px)`"
        closable
        draggable
        fullable
        :style="{ '--wui-drawer-width': widths[2] }"
        @open-change="event => event.target === event.currentTarget && !event.detail.open && closeLevel(2)"
      >
        <p>第 3 层（可拖拽 / 可全屏）。窄层上面再叠宽层时，左缘仍保持可见。</p>
        <web-ui-button slot="footer" variant="secondary" full @click="openLevel(3)">打开第 4 层</web-ui-button>

        <web-ui-drawer
          :open="levels[3]"
          :heading="`${titles[3]} (320px, 顶层)`"
          closable
          draggable
          fullable
          :style="{ '--wui-drawer-width': widths[3] }"
          @open-change="event => event.target === event.currentTarget && !event.detail.open && closeLevel(3)"
        >
          <p>第 4 层，顶层（可拖拽 / 可全屏）。关闭后逐层恢复原尺寸。</p>
        </web-ui-drawer>
      </web-ui-drawer>
    </web-ui-drawer>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const titles = ['概览', '详情', '设置', '确认']
const widths = ['300px', '280px', '240px', '320px']

const levels = ref([false, false, false, false])

function openLevel(index: number) {
  levels.value = levels.value.map((value, i) => (i < index ? value : i === index))
}

function closeLevel(index: number) {
  levels.value = levels.value.map((value, i) => (i < index ? value : false))
}
</script>
```

### 同级叠放

同级挂载的 drawer 会按打开顺序自动叠放，按任意顺序关闭后其余层自动重排。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState([false, false, false])

  function setAt(index: number, value: boolean) {
    setOpen(current => current.map((item, i) => (i === index ? value : item)))
  }

  return (
    <>
      <web-ui-button onClick={() => setAt(0, true)}>打开 drawer 1</web-ui-button>

      {open.map((value, index) => (
        <web-ui-drawer
          key={index}
          open={value}
          heading={`同级 drawer ${index + 1}`}
          closable
          onopen-change={event => setAt(index, event.detail.open)}
        >
          <p>
            第 {index + 1} 个同级 drawer。
            {index < open.length - 1 ? '从页脚打开下一层。' : '关闭后观察剩余层级重新排列。'}
          </p>
          {index < open.length - 1 && (
            <web-ui-button slot="footer" variant="secondary" full onClick={() => setAt(index + 1, true)}>
              打开 drawer {index + 2}
            </web-ui-button>
          )}
        </web-ui-drawer>
      ))}
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open[0] = true">打开 drawer 1</web-ui-button>

  <web-ui-drawer
    v-for="(value, index) in open"
    :key="index"
    :open="value"
    :heading="`同级 drawer ${index + 1}`"
    closable
    @open-change="open[index] = $event.detail.open"
  >
    <p>
      第 {{ index + 1 }} 个同级 drawer。{{
        index < open.length - 1 ? '从页脚打开下一层。' : '关闭后观察剩余层级重新排列。'
      }}
    </p>
    <web-ui-button
      v-if="index < open.length - 1"
      slot="footer"
      variant="secondary"
      full
      @click="open[index + 1] = true"
    >
      打开 drawer {{ index + 2 }}
    </web-ui-button>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref([false, false, false])
</script>
```

### CSS 变量

通过 `--wui-drawer-bg`、`--wui-drawer-radius` 与 `--wui-drawer-inset`（设为 `0` 即贴边）自定义抽屉外观。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>打开贴边白色 drawer</web-ui-button>

      <web-ui-drawer
        open={open}
        heading="贴边白色 drawer"
        closable
        className="[--wui-drawer-bg:#fff] [--wui-drawer-radius:0] [--wui-drawer-inset:0] [--wui-color-text:#262626] [--wui-color-surface-control:#e5e5e5]"
        onopen-change={event => setOpen(event.detail.open)}
      >
        <p className="text-neutral-800">背景、圆角与视口留边都由 CSS 变量控制。</p>
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">打开贴边白色 drawer</web-ui-button>

  <web-ui-drawer
    :open="open"
    heading="贴边白色 drawer"
    closable
    class="[--wui-drawer-bg:#fff] [--wui-drawer-radius:0] [--wui-drawer-inset:0] [--wui-color-text:#262626] [--wui-color-surface-control:#e5e5e5]"
    @open-change="open = $event.detail.open"
  >
    <p class="text-neutral-800">背景、圆角与视口留边都由 CSS 变量控制。</p>
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
```

### 自定义关闭按钮尺寸

通过 `--wui-drawer-close-size`（默认 `26px`）按比例调整内置关闭按钮及其图标尺寸。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <web-ui-button onClick={() => setOpen(true)}>打开</web-ui-button>
      <web-ui-drawer
        closable
        open={open}
        heading="示例"
        style={{ '--wui-drawer-close-size': '34px' }}
        onopen-change={event => setOpen(event.detail.open)}
      >
        示例
      </web-ui-drawer>
    </>
  )
}
```

```vue
<template>
  <web-ui-button @click="open = true">打开</web-ui-button>
  <web-ui-drawer
    closable
    :open="open"
    heading="示例"
    style="--wui-drawer-close-size: 34px"
    @open-change="open = $event.detail.open"
  >
    示例
  </web-ui-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'
const open = ref(false)
</script>
```

## API

### 属性

| 名称                | 说明                                                                                                                                                           | 类型              | 默认值    |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | --------- |
| `open`              | 抽屉可见性。                                                                                                                                                   | `boolean`         | `false`   |
| `no-scroll-lock`    | 打开时不锁定页面滚动。                                                                                                                                         | `boolean`         | `false`   |
| `no-escape-close`   | 禁止通过 Escape（及原生 `cancel` 请求）关闭；遮罩、关闭按钮与拖拽关闭不受影响。                                                                                | `boolean`         | `false`   |
| `no-backdrop-close` | 禁止点击遮罩关闭。                                                                                                                                             | `boolean`         | `false`   |
| `controlled`        | 用户关闭仅请求 `open=false`，由调用方回写。                                                                                                                    | `boolean`         | `false`   |
| `placement`         | 滑入方向：`right`（默认）、`left`、`top`、`bottom`。                                                                                                           | `DrawerPlacement` | `'right'` |
| `heading`           | 标题文字，`header` 插槽为空时作为标题显示。                                                                                                                    | `string`          | `''`      |
| `closable`          | 显示内置关闭按钮。                                                                                                                                             | `boolean`         | `false`   |
| `headless`          | 仅保留 overlay 行为，默认插槽不渲染内置抽屉界面。                                                                                                              | `boolean`         | `false`   |
| `aria-dialog-label` | 原生 dialog 的可访问名称；`headless` 下必须提供。`dialog-label` 也可用。                                                                                       | `string`          | `''`      |
| `aria-close-label`  | 内置关闭按钮的无障碍名称；未设置时回退内置英文文案（`Close`）。                                                                                                | `string`          | `''`      |
| `draggable`         | 在抽屉内缘显示拖拽条，支持拖拽关闭手势。                                                                                                                       | `boolean`         | `false`   |
| `drag-handle-only`  | 仅将拖拽热区（含悬停抓手光标与胶囊高亮）收敛到拖拽条胶囊附近，而非覆盖整条内缘（需配合 `draggable`）。                                                         | `boolean`         | `false`   |
| `fullable`          | 拖拽全屏（需 `draggable`）：向外拖过行程阈值或快甩外拉松手，抽屉吸附为占满视口的形态；回拉越过恢复阈值后本次手势停在原尺寸，新起手势拖过关闭阈值或快甩才关闭。 | `boolean`         | `false`   |
| `page-shift`        | 打开时背景页面朝抽屉的进场方向移动。按打开顺序决定层级和偏移，嵌套层与同级层规则相同；关闭任意层后其余层重新计算。减少动效模式下不生效。                       | `boolean`         | `false`   |

### 事件

| 名称          | 说明                                                                    |
| ------------- | ----------------------------------------------------------------------- |
| `open-change` | 用户请求开合；`detail.open` 为目标状态。受控模式下由调用方回写 `open`。 |

### Slot

| 名称      | 说明         |
| --------- | ------------ |
| `default` | 正文内容。   |
| `header`  | 顶部标题区。 |
| `footer`  | 底部操作区。 |

### 方法

| 名称      | 说明                           |
| --------- | ------------------------------ |
| `show()`  | 打开抽屉；已打开时不产生效果。 |
| `close()` | 关闭抽屉；已关闭时不产生效果。 |

### CSS 自定义属性

| 名称                              | 说明                                                                                                                                                                | 默认值                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `--wui-drawer-width`              | 抽屉宽度                                                                                                                                                            | `320px`                                        |
| `--wui-drawer-height`             | 抽屉高度（上/下）                                                                                                                                                   | `300px`                                        |
| `--wui-drawer-bg`                 | 抽屉背景色                                                                                                                                                          | `var(--wui-color-surface-overlay)`             |
| `--wui-drawer-radius`             | 浮动卡片圆角（非 headless）                                                                                                                                         | `var(--wui-radius-overlay, 28px)`              |
| `--wui-drawer-inset`              | 浮动卡片视口留边（非 headless）；置 `0` 为贴边几何                                                                                                                  | `8px`                                          |
| `--wui-drawer-inset-top`          | 左侧浮动抽屉的上方留边                                                                                                                                              | `--wui-drawer-inset`                           |
| `--wui-drawer-inset-left`         | 左侧浮动抽屉的左侧留边                                                                                                                                              | `--wui-drawer-inset`                           |
| `--wui-drawer-inset-bottom`       | 左侧浮动抽屉的下方留边                                                                                                                                              | `--wui-drawer-inset`                           |
| `--wui-drawer-nested-peek-base`   | 嵌套堆叠露边基准 `A`（`width <= 640px` 时为 `28.8px`）；堆叠总宽按 `A · ln(n)` 增长，单层因此完全不动，每多一层新增的露边递减。置 `0` 关闭露边。详见下方说明        | `43.2px`                                       |
| `--wui-drawer-overlay-bg`         | 遮罩背景色，取 `--wui-color-backdrop`                                                                                                                               | 浅 `rgb(0 0 0 / 0.12)`，深 `rgb(0 0 0 / 0.48)` |
| `--wui-drawer-drag-zone-size`     | 拖拽关闭（`draggable`）时命中区的厚度                                                                                                                               | `20px`                                         |
| `--wui-drawer-drag-zone-inset`    | 拖拽区与它避让的那一节（`placement=bottom` 的头部 / `placement=top` 的页脚）之间的呼吸间距；该节不存在时为 0                                                        | `var(--wui-space-1, 4px)`                      |
| `--wui-drawer-drag-bar-thickness` | 拖拽条胶囊厚度（短轴）                                                                                                                                              | `4px`                                          |
| `--wui-drawer-drag-bar-length`    | 拖拽条胶囊长度（沿抽屉边缘）                                                                                                                                        | `56px`                                         |
| `--wui-drawer-drag-handle-pad`    | 开启 `drag-handle-only` 时，拖拽条胶囊两端额外扩展的热区边距                                                                                                        | `8px`                                          |
| `--wui-drawer-drag-edge-size`     | 可抓取边缘的厚度（仅上下 placement）。命中范围包含胶囊外沿，拖拽区域始终覆盖胶囊；默认值与 `--wui-drawer-drag-zone-size` 相同，因此拖拽条不会比旁边的拖拽区域更难按 | `20px`                                         |
| `--wui-drawer-header-padding`     | 头部区域内边距                                                                                                                                                      | `16px 20px`                                    |
| `--wui-drawer-close-top`          | 内置关闭按钮相对头部顶部的偏移                                                                                                                                      | `16px`                                         |
| `--wui-drawer-close-right`        | 内置关闭按钮相对抽屉右缘的偏移                                                                                                                                      | `16px`                                         |
| `--wui-drawer-content-padding`    | 内容区内边距；拖拽条的位置与内容内边距无关                                                                                                                          | `20px`                                         |
| `--wui-drawer-footer-padding`     | 页脚区域内边距                                                                                                                                                      | `16px 20px`                                    |

## FAQ

### 在 Vue 中如何动态绑定布尔属性？

在 Vue 模板中不要直接写 `:no-escape-close="cond"`、`:no-backdrop-close="cond"`、`:drag-handle-only="cond"` 或 `:draggable="cond"`（`false` 会被序列化为 `="false"`，按 HTML 布尔属性规则仍被视为 `true`）。请改用 DOM property 绑定（`.noEscapeClose="cond"`、`.noBackdropClose="cond"`、`.dragHandleOnly="cond"`、`.draggable="cond"`），或写成 `:attr="cond || undefined"`。

### no-escape-close、controlled 与命令式调用有哪些注意点？

程序式调用 `show()` / `close()` 不派发 `open-change`。开启 `no-escape-close` 后，抽屉仍会拦截 Escape 按键以免穿透到下层浮层，适合进行中操作禁用取消时同步开启。`controlled` 模式下拖拽超过关闭阈值后只派发 `open-change(false)`，若 `120ms` 内未回写 `open` 则自动弹回打开位。点击遮罩关闭仅响应轻点，从面板或遮罩按下后在别处松开不会触发关闭。

### 使用 page-shift 时需要注意哪些配置？

`page-shift` 会整体移动页面（包含其中的 `position: fixed` 内容，不影响其他已打开的 dialog 或抽屉），且不会覆盖页面上已有的 `transform`（也可与 `shake()` 同时使用）。偏移距离随视口缩放自动更新，拖拽面板时保持不动，在 `prefers-reduced-motion`（或 `<web-ui-theme motion="reduced">`）下不生效。建议为 `html` 设置与内容一致的背景色，避免偏移露出的边缘色差：

```css
html {
  background: var(--wui-color-page, #fff);
}
```

### draggable、drag-handle-only 与 fullable 的拖拽手势如何运作？

开启 `draggable` 后，朝关闭方向拖过自身尺寸 35% 或快速甩动即可关闭（不支持拖拽打开）。拖拽区内的交互控件可正常点击（自绘控件需带 `role` 或 `tabindex`），开启 `drag-handle-only` 可将热区、抓手光标与胶囊高亮收敛到拖拽条附近，避免遮挡贴边控件。开启 `fullable` 后，向外拖过阈值（或双击拖拽条）会吸附为占满视口（减去 `--wui-drawer-inset`）的全屏形态；回拉越过恢复阈值后会恢复原尺寸并锁定本次手势停在原尺寸，需重新起手才能关闭或再次全屏。

### 在 React 中使用 headless 时如何设置 aria-dialog-label？

`headless` 模式下必须提供 `aria-dialog-label`（或 `dialog-label`）作为原生 `<dialog>` 的可访问名称。在 React 中建议通过 ref 回调设置 `element.ariaDialogLabel` property，避免 React 将组件专用名称当作标准 `aria-*` 属性校验。

### drawer 如何处理视口安全区？

非 `headless` 的悬浮抽屉会自动按 `--wui-safe-area-top`、`--wui-safe-area-bottom`、`--wui-safe-area-left` 与 `--wui-safe-area-right`（默认 `env(safe-area-inset-*, 0px)`）避让视口安全区。如果宿主应用已自行处理安全区，可在宿主或祖先上设置 `--wui-safe-area-*: 0px` 关闭。开启 `headless` 后，组件不会强制添加安全区内边距，由插槽内容自行控制。

### 如何调整嵌套叠放露边距离或切换浅色背景？

在宿主或祖先上覆盖 `--wui-drawer-nested-peek-base`（桌面端默认 `43.2px`、窄视口默认 `28.8px`）即可统一调整堆叠露边距离，设为 `0` 可关闭露边。将 `--wui-drawer-bg` 设为固定浅色（如 `#fff`）时，建议同时覆盖 `--wui-color-text` 与 `--wui-color-surface-control`，保证标题和关闭按钮在深浅主题下都清晰可读。
