# Toast

[English](./toast.md) | 简体中文

命令式 toast 通知 API（`toast()`），支持类型快捷方法、六个视口位置、按 `id` 合并更新与程序式关闭。

## 示例

### 状态画廊与快捷操作

静态预览 4 种语义状态（`success`、`info`、`warning`、`error`）的视觉气质，并可通过下方按钮调用 `toast.success`、`toast.info`、`toast.warning`、`toast.error` 实时弹出。

```tsx
import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex w-full flex-col items-start gap-4">
      <div className="flex flex-wrap gap-3">
        <web-ui-toast
          visible
          no-close-button
          type="success"
          heading="更改已保存"
          message="刚刚已同步至云端"
        ></web-ui-toast>
        <web-ui-toast
          visible
          no-close-button
          type="info"
          heading="有可用更新"
          message="2.4 版本已准备就绪"
        ></web-ui-toast>
        <web-ui-toast
          visible
          no-close-button
          type="warning"
          heading="存储空间即将用满"
          message="已使用 50 GB 配额的 92%"
        ></web-ui-toast>
        <web-ui-toast
          visible
          no-close-button
          type="error"
          heading="导出失败"
          message="请检查网络连接后重试"
        ></web-ui-toast>
      </div>
      <div className="flex flex-wrap gap-2">
        <web-ui-button variant="secondary" onClick={() => toast.success('更改已保存', { message: '刚刚已同步至云端' })}>
          弹出 success
        </web-ui-button>
        <web-ui-button variant="secondary" onClick={() => toast.info('有可用更新', { message: '2.4 版本已准备就绪' })}>
          弹出 info
        </web-ui-button>
        <web-ui-button
          variant="secondary"
          onClick={() => toast.warning('存储空间即将用满', { message: '已使用 50 GB 配额的 92%' })}
        >
          弹出 warning
        </web-ui-button>
        <web-ui-button variant="secondary" onClick={() => toast.error('导出失败', { message: '请检查网络连接后重试' })}>
          弹出 error
        </web-ui-button>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full flex-col items-start gap-4">
    <div class="flex flex-wrap gap-3">
      <web-ui-toast
        visible
        no-close-button
        type="success"
        heading="更改已保存"
        message="刚刚已同步至云端"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="info"
        heading="有可用更新"
        message="2.4 版本已准备就绪"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="warning"
        heading="存储空间即将用满"
        message="已使用 50 GB 配额的 92%"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="error"
        heading="导出失败"
        message="请检查网络连接后重试"
      ></web-ui-toast>
    </div>
    <div class="flex flex-wrap gap-2">
      <web-ui-button variant="secondary" @click="showSuccess">弹出 success</web-ui-button>
      <web-ui-button variant="secondary" @click="showInfo">弹出 info</web-ui-button>
      <web-ui-button variant="secondary" @click="showWarning">弹出 warning</web-ui-button>
      <web-ui-button variant="secondary" @click="showError">弹出 error</web-ui-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

function showSuccess() {
  toast.success('更改已保存', { message: '刚刚已同步至云端' })
}

function showInfo() {
  toast.info('有可用更新', { message: '2.4 版本已准备就绪' })
}

function showWarning() {
  toast.warning('存储空间即将用满', { message: '已使用 50 GB 配额的 92%' })
}

function showError() {
  toast.error('导出失败', { message: '请检查网络连接后重试' })
}

onBeforeUnmount(() => toast.clear())
</script>
```

### 位置

通过 `position` 将 toast 放置在视口六个固定方位中的任意一处。

```tsx
import { toast, type ToastPosition } from '@greypan/web-ui'
import { useEffect } from 'react'

const POSITIONS: ToastPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right'
]

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="grid max-w-md grid-cols-3 gap-2">
      {POSITIONS.map(position => (
        <web-ui-button key={position} full variant="secondary" onClick={() => toast.info(position, { position })}>
          {position}
        </web-ui-button>
      ))}
    </div>
  )
}
```

```vue
<template>
  <div class="grid max-w-md grid-cols-3 gap-2">
    <web-ui-button v-for="position in POSITIONS" :key="position" full variant="secondary" @click="notify(position)">
      {{ position }}
    </web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { toast, type ToastPosition } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

const POSITIONS: ToastPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right'
]

function notify(position: ToastPosition) {
  toast.info(position, { position })
}

onBeforeUnmount(() => toast.clear())
</script>
```

### 完整选项

在单次 `toast()` 调用中组合 `heading`、`message`、`position`、`duration`、`closable` 与 `showTimestamp`。

```tsx
import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex flex-wrap gap-2">
      <web-ui-button
        onClick={() => {
          toast({
            heading: '已保存',
            message: '改动已写入云端',
            type: 'info',
            position: 'top-center',
            duration: 4000,
            closable: true,
            showTimestamp: true
          })
        }}
      >
        带标题与关闭按钮
      </web-ui-button>
      <web-ui-button
        variant="secondary"
        onClick={() => {
          toast({
            heading: '正在后台同步',
            message: '该提示将在 6 秒后自动关闭',
            type: 'warning',
            position: 'bottom-right',
            duration: 6000,
            closable: false
          })
        }}
      >
        不显示关闭按钮
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-2">
    <web-ui-button @click="notify">带标题与关闭按钮</web-ui-button>
    <web-ui-button variant="secondary" @click="notifyWithoutClose">不显示关闭按钮</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

function notify() {
  toast({
    heading: '已保存',
    message: '改动已写入云端',
    type: 'info',
    position: 'top-center',
    duration: 4000,
    closable: true,
    showTimestamp: true
  })
}

function notifyWithoutClose() {
  toast({
    heading: '正在后台同步',
    message: '该提示将在 6 秒后自动关闭',
    type: 'warning',
    position: 'bottom-right',
    duration: 6000,
    closable: false
  })
}

onBeforeUnmount(() => toast.clear())
</script>
```

### 合并为一条 toast

复用相同的 `id` 原地更新已有 toast，避免重复堆叠多条通知。

```tsx
import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

const UPLOAD_ID = 'demo-upload'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex flex-wrap gap-2">
      <web-ui-button onClick={() => toast.info('正在上传 0%', { id: UPLOAD_ID, duration: 0 })}>开始上传</web-ui-button>
      <web-ui-button variant="secondary" onClick={() => toast.info('正在上传 60%', { id: UPLOAD_ID })}>
        进度 60%
      </web-ui-button>
      <web-ui-button variant="secondary" onClick={() => toast.success('上传完成', { id: UPLOAD_ID, duration: 3000 })}>
        完成
      </web-ui-button>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-wrap gap-2">
    <web-ui-button @click="start">开始上传</web-ui-button>
    <web-ui-button variant="secondary" @click="progress">进度 60%</web-ui-button>
    <web-ui-button variant="secondary" @click="finish">完成</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

const UPLOAD_ID = 'demo-upload'

function start() {
  toast.info('正在上传 0%', { id: UPLOAD_ID, duration: 0 })
}

function progress() {
  toast.info('正在上传 60%', { id: UPLOAD_ID })
}

function finish() {
  toast.success('上传完成', { id: UPLOAD_ID, duration: 3000 })
}

onBeforeUnmount(() => toast.clear())
</script>
```

### 关闭

通过 `toast.close(id)` 关闭指定 toast，或使用 `toast.clear()` 一次清空全部通知。

```tsx
import { toast } from '@greypan/web-ui'
import { useEffect, useState } from 'react'

const DEMO_ID = 'demo-close'

export default function Demo() {
  const [last, setLast] = useState('—')

  useEffect(() => () => toast.clear(), [])

  function create() {
    const id = toast.info('已关闭自动消失', {
      id: DEMO_ID,
      duration: 0,
      message: '这条通知需要手动或代码关闭'
    })
    setLast(`已创建 (${id})`)
  }

  function closeOne() {
    toast.close(DEMO_ID)
    setLast(`toast.close(${DEMO_ID})`)
  }

  function clearAll() {
    toast.clear()
    setLast('toast.clear()')
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap gap-2">
        <web-ui-button onClick={create}>创建常驻通知</web-ui-button>
        <web-ui-button variant="secondary" onClick={closeOne}>
          关闭这一条
        </web-ui-button>
        <web-ui-button variant="secondary" onClick={clearAll}>
          清空全部
        </web-ui-button>
      </div>
      <output className="text-sm text-(--wui-color-text-secondary)">最近操作：{last}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <div class="flex flex-wrap gap-2">
      <web-ui-button @click="create">创建常驻通知</web-ui-button>
      <web-ui-button variant="secondary" @click="closeOne">关闭这一条</web-ui-button>
      <web-ui-button variant="secondary" @click="clearAll">清空全部</web-ui-button>
    </div>
    <output class="text-sm text-(--wui-color-text-secondary)">最近操作：{{ last }}</output>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount, ref } from 'vue'

const DEMO_ID = 'demo-close'
const last = ref('—')

function create() {
  const id = toast.info('已关闭自动消失', {
    id: DEMO_ID,
    duration: 0,
    message: '这条通知需要手动或代码关闭'
  })
  last.value = `已创建 (${id})`
}

function closeOne() {
  toast.close(DEMO_ID)
  last.value = `toast.close(${DEMO_ID})`
}

function clearAll() {
  toast.clear()
  last.value = 'toast.clear()'
}

onBeforeUnmount(() => toast.clear())
</script>
```

## API

### 选项

| 名称            | 说明                                                         | 类型                  | 默认值        |
| --------------- | ------------------------------------------------------------ | --------------------- | ------------- |
| `message`       | 正文；可省略。                                               | `string`              | `''`          |
| `type`          | 类型：`success`、`info`、`warning`、`error`。                | `ToastType`           | `'info'`      |
| `duration`      | 自动关闭时间（ms），0 表示不自动关闭；`error` 默认 `5000`。  | `number`              | `3000`        |
| `closable`      | 展示关闭按钮。                                               | `boolean`             | `true`        |
| `showTimestamp` | 展示创建时间戳。                                             | `boolean`             | `false`       |
| `action`        | 右侧快捷操作按钮（`ToastAction`）；`upsert` 传 `null` 清除。 | `ToastAction \| null` | `null`        |
| `id`            | 合并键：同一个 `id` 再次调用是更新那一条。                   | `string`              | 自动生成      |
| `heading`       | 粗体标题；直接传字符串时文本写在这里。                       | `string`              | `''`          |
| `position`      | 屏幕位置。                                                   | `ToastPosition`       | `'top-right'` |
| `target`        | 用于查找最近主题的 overlay 容器。                            | `Element`             | -             |
| `container`     | 显式挂载容器（最高优先级）。                                 | `HTMLElement`         | -             |

### 方法

| 名称                               | 说明                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------- |
| `toast(headingOrOptions)`          | 创建或更新一条 toast，返回它的最终 id；直接传字符串等价于 `{ heading }`。 |
| `toast.success(heading, options?)` | 创建一条 `success` 类型的 toast。                                         |
| `toast.info(heading, options?)`    | 创建一条 `info` 类型的 toast。                                            |
| `toast.warning(heading, options?)` | 创建一条 `warning` 类型的 toast。                                         |
| `toast.error(heading, options?)`   | 创建一条 `error` 类型的 toast；它的默认时长是 `5000`，比其余类型更长。    |
| `toast.close(id)`                  | 关闭指定 id 的那条 toast，覆盖它出现的每个阶段。                          |
| `toast.clear()`                    | 一次关闭当前全部 toast。                                                  |

### 行为说明

命令式入口没有其他必经步骤。`toast()` 自行把 toast 挂载到最近的主题的 overlay 容器（没有主题作用域时回退到全局默认容器）。`target` 用来解析最近的主题作用域。`container` 显式指定挂载容器，优先级高于主题作用域。

直接传字符串时，`toast()` 与四个快捷方法都把它写进 `heading`，从不写进 `message`；需要标题下的正文行时，在选项里传 `message`。

当 Web UI 管理的模态层打开时，自动挂载的 toast 会迁移到当前模态层，保持在视口边缘可见；模态层关闭后返回原来的 overlay。显式指定 `container` 时继续使用该容器；第三方模态层不参与自动管理。

同一个 tick 内、尚未挂载的 toast 仍能被同 `id` 的调用改写，最终只产生一条。

悬停或键盘焦点进入 toast（如聚焦操作按钮）时会暂停自动关闭计时器。指针离开且焦点移出后续跑剩余时间，不会重新计满。

暂停期间如果漏掉 `pointerleave`（指针拖出窗口，或元素在悬停中被移动、移出），计时也会恢复，不会永久停在屏幕上。

```ts
import { toast } from '@greypan/web-ui'

// 创建
toast.success('操作成功')
toast.error('出错了', { duration: 5000 })
toast.info('提示信息')
toast.warning('请注意')

// 带 option
const id = toast({ message: '自定义', type: 'info', position: 'bottom-right', duration: 4000, closable: true })

// 关闭
toast.close(id)
toast.clear()

// upsert：同一 id 再次调用是更新那一条，而不是再建一条
toast.error('网络连接中断，正在重试…', { id: 'network' })
toast.error('网络连接中断（第 2 次重试）', { id: 'network' })

// 一条 toast 的完整生命周期
toast.info('上传中 0%', { id: 'upload', duration: 0 })
toast.info('上传中 60%', { id: 'upload' }) // 省略 duration，计时不动
toast.success('上传完成', { id: 'upload', duration: 3000 }) // 换 type，重新开始倒计时
```

每次调用都返回这条 toast 的最终 id，调用方不用区分是新建还是更新。

### upsert 语义

同一 `id` 再次调用的结果，下面每条依次给出目标状态与结果：

- 已挂载 / 返回同一个 id；给出的字段覆盖，未给出的保持原值
- 同 tick 内仍未挂载 / 合并进那条待挂载的 toast，挂载后生效，不产生第二条
- 已关闭或正在退场 / 新建一条；正在退场的那条自行播完退场动画

`duration` 只有显式传入才重启倒计时（悬停暂停期间例外：新值要等指针离开后才开始生效）；`message`、`heading`、`type` 不影响计时。

`toast.error` 的 5000 默认值在创建时作为回退应用，不算显式传入，因此重复调用 `toast.error(msg, { id })` 不会重置倒计时。

`position` 变化会把 toast 移到新位置，并保留剩余计时。如果倒计时已经到期，它会直接退场，不会一直留着。

`container` 与 `target` 以首次调用为准。自动迁移到受管理的模态层时保留原有主题作用域。

### 关闭语义

`toast.close(id)` 覆盖 toast 出现的每个阶段，包括还没开始显示的两种情况，下面每条依次给出目标状态与结果：

- 已显示 / 播放退场动画，结束后派发 `toast-close`
- 已挂载但尚未显示 / 立即派发 `toast-close`
- 同 tick 内仍未挂载 / 不会出现，也不派发事件
- 已在退场 / 空操作，由那条 toast 自己播完退场

`toast.clear()` 的规则相同：队列里的条目一并取消，已挂载的全部关闭。

### 属性

| 名称              | 说明                                                                                | 类型                  | 默认值        |
| ----------------- | ----------------------------------------------------------------------------------- | --------------------- | ------------- |
| `type`            | 类型：`success`、`info`、`warning`、`error`。                                       | `ToastType`           | `'info'`      |
| `position`        | 屏幕位置。                                                                          | `ToastPosition`       | `'top-right'` |
| `heading`         | 粗体标题；`message` 为空时它是唯一的文本行。                                        | `string`              | `''`          |
| `message`         | 正文。                                                                              | `string`              | `''`          |
| `duration`        | 自动关闭时间（ms），0 表示不自动关闭；`error` 回退为 `5000`。                       | `number`              | `3000`        |
| `no-close-button` | 隐藏关闭按钮。                                                                      | `boolean`             | `false`       |
| `show-timestamp`  | 展示创建时间戳。                                                                    | `boolean`             | `false`       |
| `visible`         | 是否可见。                                                                          | `boolean`             | `false`       |
| `toastId`         | 合并键；只能通过 property 设置，由 `toast()` 写入。                                 | `string`              | `''`          |
| `action`          | 右侧操作按钮配置（`{ label, onClick, dismissOnClick? }`）；只能通过 property 设置。 | `ToastAction \| null` | `null`        |

### 事件

| 名称          | 说明                                           |
| ------------- | ---------------------------------------------- |
| `toast-close` | 退场结束后派发，`detail` 含 `id` 与 `reason`。 |

### 元素属性与方法

命令式入口下，`toast()` 会写入 `<web-ui-toast>` 的这些属性：合并键写在 `toastId` 上（只能通过 property 设置），其余与上面的属性表一一对应。

元素自身还公开一组实例方法：`show()` 播放入场（把 `visible` 设为 `true`），并在 `duration` 大于 0 时开始计时。

`dismiss(reason?)` 关闭并派发 `toast-close`，已显示时先播退场动画，未显示时立即派发，`reason` 取 `ToastCloseReason`，默认 `'programmatic'`。

`setDuration(ms)` 更新 `duration` 并按新值重排计时，`ms` 为 0 表示不再自动关闭。

`pauseAutoClose()` 记下剩余时间并暂停计时，与 `resumeAutoClose()` 成对使用。

`startAutoClose()` 按当前 `duration` 重排自动关闭计时。

### CSS 自定义属性

| 名称                            | 说明                                                                                                                                                                                                                  | 默认值 |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `--wui-toast-viewport-gap`      | Toast 到视口边缘的可见距离                                                                                                                                                                                            | `16px` |
| `--wui-toast-container-padding` | 容器预留的扩散阴影绘制空间                                                                                                                                                                                            | `40px` |
| `--wui-toast-top-offset`        | 顶部 Toast 容器的额外下移量，用于避让固定头部；只影响 `top-*` 位置。容器还会自动叠加 `--wui-safe-area-*`；若 `--wui-toast-top-offset` 已包含 `env(safe-area-inset-top)`，可设 `--wui-safe-area-top: 0px` 避免重复计算 | `0px`  |

## FAQ

### 直接传字符串给 toast() 时，它会作为 heading 还是 message？

直接传给 `toast()` 或四个快捷方法的字符串始终写入 `heading`，不会写入 `message`。需要在标题下方显示正文时，请在选项对象中传入 `message`。

### 用相同 id 更新 toast 时，为什么倒计时有时不会重置？

仅更新 `heading`、`message` 或 `type` 会保留剩余倒计时，只有显式传入 `duration` 才会重新计时（若正处于悬停暂停，则等指针离开后生效）。`toast.error` 默认的 `5000` ms 仅在创建时作为回退值，不算显式传入，因此重复调用 `toast.error(msg, { id })` 不会重置倒计时。传入 `duration: 0` 可禁用自动关闭。

### 悬停暂停和已打开的模态层对 toast 有什么影响？

鼠标悬停会暂停自动关闭计时器，指针离开后继续剩余时长。当受管理的 Web UI 模态层打开时，自动挂载的 toast 会迁移到当前模态层以保持可见，关闭后再迁回；显式指定 `container` 时则始终保持在该容器中。
