# Checkbox

[English](./checkbox.md) | 简体中文

单个表单关联复选框，支持点击、Enter 和 Space 切换，选中时将 `value` 提交到 `FormData`。

## 示例

### 基础用法

绑定 `checked` 并监听 `change`（或 `input`）以管理复选框状态，标签文案放在默认插槽中。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [channels, setChannels] = useState(['email'])

  function toggle(channel: string) {
    setChannels(current =>
      current.includes(channel) ? current.filter(item => item !== channel) : [...current, channel]
    )
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-checkbox checked={channels.includes('email')} onChange={() => toggle('email')}>
        邮件通知
      </web-ui-checkbox>
      <web-ui-checkbox checked={channels.includes('sms')} onChange={() => toggle('sms')}>
        短信通知
      </web-ui-checkbox>
      <output className="text-sm text-(--wui-color-text-secondary)">
        已选择：{channels.join('、') || '还没有选中项'}
      </output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-checkbox :checked="channels.includes('email')" @change="toggle('email')">邮件通知</web-ui-checkbox>
    <web-ui-checkbox :checked="channels.includes('sms')" @change="toggle('sms')">短信通知</web-ui-checkbox>
    <output class="text-sm text-(--wui-color-text-secondary)"
      >已选择：{{ channels.join('、') || '还没有选中项' }}</output
    >
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const channels = ref(['email'])

function toggle(channel: string) {
  channels.value = channels.value.includes(channel)
    ? channels.value.filter(item => item !== channel)
    : [...channels.value, channel]
}
</script>
```

### 禁用

设置 `disabled` 可禁用交互并跳过表单校验。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-checkbox checked disabled>
        邮件通知（已选中，禁用）
      </web-ui-checkbox>
      <web-ui-checkbox disabled>短信通知（禁用）</web-ui-checkbox>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-checkbox :checked="true" disabled>邮件通知（已选中，禁用）</web-ui-checkbox>
    <web-ui-checkbox disabled>短信通知（禁用）</web-ui-checkbox>
  </div>
</template>
```

### 表单值

配置 `name`、`value` 与 `required` 即可接入原生 `<form>` 的提交、重置和必填校验。

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')

  return (
    <form
      ref={formRef}
      className="flex flex-col items-start gap-3"
      onSubmit={event => {
        event.preventDefault()
        const fields: string[] = []
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === 'string') fields.push(`${name}=${value}`)
        }
        setSubmitted(fields.join(' · '))
      }}
    >
      <web-ui-checkbox name="channel" value="email">
        邮件
      </web-ui-checkbox>
      <web-ui-checkbox name="channel" value="sms">
        短信
      </web-ui-checkbox>
      <web-ui-checkbox name="agreement" value="yes" required>
        我已阅读并同意服务条款
      </web-ui-checkbox>
      <div className="flex items-center gap-3">
        <web-ui-button type="submit">提交</web-ui-button>
        <web-ui-button
          onClick={() => {
            formRef.current?.reset()
            setSubmitted('')
          }}
        >
          重置
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">
          {submitted === '' ? '尚未提交' : submitted}
        </output>
      </div>
    </form>
  )
}
```

```vue
<template>
  <form ref="form" class="flex flex-col items-start gap-3" @submit="onSubmit">
    <web-ui-checkbox name="channel" value="email">邮件</web-ui-checkbox>
    <web-ui-checkbox name="channel" value="sms">短信</web-ui-checkbox>
    <web-ui-checkbox name="agreement" value="yes" required>我已阅读并同意服务条款</web-ui-checkbox>
    <div class="flex items-center gap-3">
      <web-ui-button type="submit">提交</web-ui-button>
      <web-ui-button @click="reset">重置</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">{{ submitted === '' ? '尚未提交' : submitted }}</output>
    </div>
  </form>
</template>

<script setup lang="ts">
import { useTemplateRef, ref } from 'vue'

const submitted = ref('')
const form = useTemplateRef('form')

function onSubmit(event: Event) {
  event.preventDefault()
  const fields: string[] = []
  for (const [name, value] of new FormData(event.currentTarget as HTMLFormElement)) {
    if (typeof value === 'string') fields.push(`${name}=${value}`)
  }
  submitted.value = fields.join(' · ')
}

function reset() {
  form.value?.reset()
  submitted.value = ''
}
</script>
```

## API

### 属性

| 名称       | 说明                 | 类型      | 默认值  |
| ---------- | -------------------- | --------- | ------- |
| `checked`  | 选中状态。           | `boolean` | `false` |
| `value`    | 选中时提交的表单值。 | `string`  | `''`    |
| `name`     | 表单字段名。         | `string`  | `''`    |
| `disabled` | 禁用状态。           | `boolean` | `false` |
| `required` | 必填校验。           | `boolean` | `false` |

### 事件

| 名称     | 说明                                              |
| -------- | ------------------------------------------------- |
| `input`  | 用户切换选中状态时派发：点击，或按 Enter / 空格。 |
| `change` | 与 `input` 在同一次用户操作里一起派发。           |

### Slot

| 名称      | 说明                                              |
| --------- | ------------------------------------------------- |
| `default` | 标签文本；为空时收掉 indicator 与标签之间的间距。 |

## FAQ

### checkbox 如何向 FormData 提交值？

未选中的复选框不会写入 `FormData`；选中且 `value` 为空时默认提交 `'on'`（与原生复选框一致）。如需将多个复选框收敛为单个 `string[]` 并统一管理事件、禁用态与必填校验，请使用 `<web-ui-checkbox-group>`。

### 为什么 checkbox group 内的子项不会向外派发独立事件？

当 `<web-ui-checkbox>` 位于 `<web-ui-checkbox-group>` 内部时，子项自身派发的 `input` 与 `change` 不会向外透出，而是由 `<web-ui-checkbox-group>` 在组宿主上统一派发一次。

### 如何在视觉隐藏标签时既保留无障碍名称又不留多余间距？

当 `default` slot 的渲染宽度为 0（留空，或仅放入 `.sr-only` 等视觉隐藏元素）时，indicator 与标签之间的间距会自动收起。不要使用 `display: none` 隐藏标签，否则会把无障碍名称从无障碍树中移除。

### 如何自定义 indicator 尺寸、圆角、对勾图标和动画？

可通过 `--wui-selection-control-size`（默认 `18px`）调整 indicator 宽高，通过 `--wui-selection-control-gap`（默认 `8px`）调整 indicator 与 label 的间距，通过 `--wui-checkbox-radius`（默认 `6px`，例如设为 `9999px` 呈现圆形多选角标）调整圆角，并通过 `--wui-checkbox-icon-size` 单独控制对勾尺寸。设置 `motion="reduced"` 可关闭勾选绘制与收回动画直接切换状态；挂载时已选中的控件显示静态对勾。
