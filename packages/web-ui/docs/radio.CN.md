# Radio

[English](./radio.md) | 简体中文

单个单选按钮控件，通常配合 `<web-ui-radio-group>` 使用以管理同组互斥单选。

## 示例

### 基础用法

独立使用时由页面维护当前选中值，并将比较结果绑定到各项的 `checked`。

```tsx
import { useState } from 'react'

export default function Demo() {
  const [plan, setPlan] = useState('basic')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-radio checked={plan === 'basic'} onChange={() => setPlan('basic')}>
        基础版
      </web-ui-radio>
      <web-ui-radio checked={plan === 'pro'} onChange={() => setPlan('pro')}>
        专业版
      </web-ui-radio>
      <output className="text-sm text-(--wui-color-text-secondary)">当前方案：{plan}</output>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-radio :checked="plan === 'basic'" @change="plan = 'basic'">基础版</web-ui-radio>
    <web-ui-radio :checked="plan === 'pro'" @change="plan = 'pro'">专业版</web-ui-radio>
    <output class="text-sm text-(--wui-color-text-secondary)">当前方案：{{ plan }}</output>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const plan = ref('basic')
</script>
```

### 禁用

通过 `disabled` 禁用单个选项并保持其当前选中态外观。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-radio checked disabled>
        企业版（已选中，禁用）
      </web-ui-radio>
      <web-ui-radio disabled>旗舰版（禁用）</web-ui-radio>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-radio :checked="true" disabled>企业版（已选中，禁用）</web-ui-radio>
    <web-ui-radio disabled>旗舰版（禁用）</web-ui-radio>
  </div>
</template>
```

### 表单值

将选中项的 `name` 与 `value` 随原生 `<form>` 提交，并在重置时恢复状态。

```tsx
import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')
  const [size, setSize] = useState('m')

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
      <web-ui-radio name="size" value="s" checked={size === 's'} onChange={() => setSize('s')}>
        小
      </web-ui-radio>
      <web-ui-radio name="size" value="m" checked={size === 'm'} onChange={() => setSize('m')}>
        中
      </web-ui-radio>
      <web-ui-radio name="size" value="l" checked={size === 'l'} onChange={() => setSize('l')}>
        大
      </web-ui-radio>
      <div className="flex items-center gap-3">
        <web-ui-button type="submit">提交</web-ui-button>
        <web-ui-button
          onClick={() => {
            formRef.current?.reset()
            setSubmitted('')
            setSize('m')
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
    <web-ui-radio name="size" value="s" :checked="size === 's'" @change="size = 's'">小</web-ui-radio>
    <web-ui-radio name="size" value="m" :checked="size === 'm'" @change="size = 'm'">中</web-ui-radio>
    <web-ui-radio name="size" value="l" :checked="size === 'l'" @change="size = 'l'">大</web-ui-radio>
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
const size = ref('m')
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
  size.value = 'm'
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

| 名称     | 说明                                                              |
| -------- | ----------------------------------------------------------------- |
| `input`  | 用户点选该项时派发：点击，或按 Enter / 空格；已是选中态时不派发。 |
| `change` | 与 `input` 在同一次用户操作里一起派发。                           |

### Slot

| 名称      | 说明                                              |
| --------- | ------------------------------------------------- |
| `default` | 标签文本；为空时收掉 indicator 与标签之间的间距。 |

## FAQ

### 为什么单独使用 radio 时点击不会取消自己或取消兄弟项？

单选控件只会进入选中态，点击已选项不会取消自己，也不会取消同 `name` 的兄弟项。需要自动维持单选、方向键导航与统一表单处理时，请配合 `<web-ui-radio-group>` 使用。

### 组内与独立使用在事件、表单提交和 required 上有什么区别？

独立使用时，选中项以 `name` 与 `value`（`value` 留空时提交 `'on'`）进入 `FormData`，自身派发 `input` / `change`，并由自身执行 `required` 校验（`valueMissing`）。放入 `<web-ui-radio-group>` 后，子项不再向外派发事件或单独校验，均由 group 统一处理。

### ARIA 属性挂在哪个元素上？

`role="radio"`、`aria-checked`、`aria-disabled` 与 `tabindex` 挂在 shadow DOM 内的交互元素上，宿主自身不带 `role`；键盘支持 Enter / Space 激活。

### 如何自定义 radio 的 indicator 尺寸？

indicator 宽高取 `--wui-selection-control-size`，内部圆点默认为其三分之一，可通过 `--wui-radio-dot-size` 单独覆盖；indicator 与标签的间距可通过 `--wui-selection-control-gap`（默认 `8px`）调整。默认插槽为空时，indicator 与标签之间的间距会自动收起。
