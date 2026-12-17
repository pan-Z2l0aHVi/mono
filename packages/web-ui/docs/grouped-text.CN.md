# Grouped Text

[English](./grouped-text.md) | 简体中文

组块文本显示组件，将卡号、手机号、金额等长串按视觉分组展示，同时保持选中复制与页内查找命中原始连续串。

## 示例

### 卡号

使用 `groups="card"` 每 4 位一组显示，选中复制与页内查找仍命中无空格原串。

```tsx
const CARD = '6222021234567890'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">不分组</div>
        <div className="font-mono">{CARD}</div>
      </div>
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">groups="card"</div>
        <web-ui-grouped-text className="font-mono" value={CARD} groups="card"></web-ui-grouped-text>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">不分组</div>
      <div class="font-mono">{{ CARD }}</div>
    </div>
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">groups="card"</div>
      <web-ui-grouped-text class="font-mono" :value="CARD" groups="card"></web-ui-grouped-text>
    </div>
  </div>
</template>

<script setup lang="ts">
const CARD = '6222021234567890'
</script>
```

### 电话号码

使用 `groups="phone"` 按 3-4-4 分组，超出部分沿用最后一档长度继续切分。

```tsx
const PHONE = '13800138000'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">11 位：3-4-4</div>
        <web-ui-grouped-text value={PHONE} groups="phone"></web-ui-grouped-text>
      </div>
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">带国家码：最后一档继续切</div>
        <web-ui-grouped-text value={`+86${PHONE}`} groups="phone"></web-ui-grouped-text>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">11 位：3-4-4</div>
      <web-ui-grouped-text :value="PHONE" groups="phone"></web-ui-grouped-text>
    </div>
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">带国家码：最后一档继续切</div>
      <web-ui-grouped-text :value="`+86${PHONE}`" groups="phone"></web-ui-grouped-text>
    </div>
  </div>
</template>

<script setup lang="ts">
const PHONE = '13800138000'
</script>
```

### 金额

使用 `groups="amount"` 从右往左每 3 位分组，并将小数点与小数部分保留在同一组。

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">有小数</div>
        <web-ui-grouped-text value="1234567.89" groups="amount"></web-ui-grouped-text>
      </div>
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">整数</div>
        <web-ui-grouped-text value="98765432" groups="amount"></web-ui-grouped-text>
      </div>
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">没有小数段：结尾的点属于整数段</div>
        <web-ui-grouped-text value="123456." groups="amount"></web-ui-grouped-text>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">有小数</div>
      <web-ui-grouped-text value="1234567.89" groups="amount"></web-ui-grouped-text>
    </div>
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">整数</div>
      <web-ui-grouped-text value="98765432" groups="amount"></web-ui-grouped-text>
    </div>
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">没有小数段：结尾的点属于整数段</div>
      <web-ui-grouped-text value="123456." groups="amount"></web-ui-grouped-text>
    </div>
  </div>
</template>
```

### 指定 group 尺寸

向 `groups` 传入逗号或空格分隔的位数（或数字数组），所有切点均落在字素簇边界上。

```tsx
const ID = '110101199003078888'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">groups="6,8,8"</div>
        <web-ui-grouped-text value={ID} groups="6,8,8"></web-ui-grouped-text>
      </div>
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">groups="4,4,4,4,4,4"</div>
        <web-ui-grouped-text value={ID} groups="4,4,4,4,4,4"></web-ui-grouped-text>
      </div>
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">emoji 整簇保留：groups="2,2"</div>
        <web-ui-grouped-text value={'\u{1F469}\u200D\u{1F4BB}'.repeat(4)} groups="2,2"></web-ui-grouped-text>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">groups="6,8,8"</div>
      <web-ui-grouped-text :value="ID" groups="6,8,8"></web-ui-grouped-text>
    </div>
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">groups="4,4,4,4,4,4"</div>
      <web-ui-grouped-text :value="ID" groups="4,4,4,4,4,4"></web-ui-grouped-text>
    </div>
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">emoji 整簇保留：groups="2,2"</div>
      <web-ui-grouped-text :value="EMOJI.repeat(4)" groups="2,2"></web-ui-grouped-text>
    </div>
  </div>
</template>

<script setup lang="ts">
const ID = '110101199003078888'
const EMOJI = '\u{1F469}\u200D\u{1F4BB}'
</script>
```

### 间隙宽度

通过 `--wui-grouped-text-gap`（默认 `0.25em`）调整组间间隙宽度，默认随字号等比缩放。

```tsx
const CARD = '6222021234567890'
const GAPS = ['0px', '2px', '6px', '12px']

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      {GAPS.map(gap => (
        <div key={gap}>
          <div className="mb-1 text-xs text-(--wui-color-text-secondary)">--wui-grouped-text-gap: {gap}</div>
          <web-ui-grouped-text
            className="font-mono"
            style={{ '--wui-grouped-text-gap': gap }}
            value={CARD}
            groups="card"
          ></web-ui-grouped-text>
        </div>
      ))}
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <div v-for="gap in GAPS" :key="gap">
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">--wui-grouped-text-gap: {{ gap }}</div>
      <web-ui-grouped-text
        class="font-mono"
        :style="{ '--wui-grouped-text-gap': gap }"
        :value="CARD"
        groups="card"
      ></web-ui-grouped-text>
    </div>
  </div>
</template>

<script setup lang="ts">
const CARD = '6222021234567890'
const GAPS = ['0px', '2px', '6px', '12px']
</script>
```

### 分隔符

设置 `separator` 在组间展示分隔符，但不会写入文本节点，不影响复制与页内查找。

```tsx
const CARD = '6222021234567890'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">separator="-"</div>
        <web-ui-grouped-text value={CARD} groups="card" separator="-"></web-ui-grouped-text>
      </div>
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">separator="·"</div>
        <web-ui-grouped-text value={CARD} groups="card" separator="·"></web-ui-grouped-text>
      </div>
    </div>
  )
}
```

```vue
<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">separator="-"</div>
      <web-ui-grouped-text :value="CARD" groups="card" separator="-"></web-ui-grouped-text>
    </div>
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">separator="·"</div>
      <web-ui-grouped-text :value="CARD" groups="card" separator="·"></web-ui-grouped-text>
    </div>
  </div>
</template>

<script setup lang="ts">
const CARD = '6222021234567890'
</script>
```

## API

### 属性

| 名称        | 说明                                                                                                                                                                                                         | 类型                          | 默认值                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | --------------------- |
| `value`     | 要显示的原始连续串。组件只读它，不回写；`Number` 请调用方自己转成字符串。                                                                                                                                    | `string`                      | `''`                  |
| `groups`    | 组形：`'card'`（每 4 位）、`'phone'`（3-4-4）、`'amount'`（从右每 3 位）这几个预设名，或逐组字素簇数 `[4, 4, 4, 4]`；字符串形式的位数表 `"4,4,4,4"` 同样认。数组通道静默丢弃非正的位数，字符串通道整串作废。 | `string \| readonly number[]` | `undefined`，即不分组 |
| `separator` | 组与组之间的展示分隔符（如 `'-'`、`'·'`）。只做展示：以生成内容渲染，不进文本节点，复制、查找与选区拿到的仍是原始连续串。见「分隔符」。                                                                      | `string`                      | `''`，即不渲染        |

### CSS 自定义属性

| 名称                     | 说明                                                                                          | 默认值   |
| ------------------------ | --------------------------------------------------------------------------------------------- | -------- |
| `--wui-grouped-text-gap` | 组间间隙宽度，作用于每组末位字素簇的 `letter-spacing`，行为见「间隙」。写在组件或任意祖先上。 | `0.25em` |

## FAQ

### groups 省略、无效或长度不足时会怎样？

`groups` 省略、为空或无法解析（如 `"cards"`、`"4,0"`）时，组件不猜测格式，直接整串不分组显示。指定位数表时，若位数用完仍有剩余字符，会沿用最后一档长度继续切分，确保不丢字符。字符串属性（`groups="4,4,4,4"`）与数组 property（`[4, 4, 4, 4]`）解析结果一致。

### 设置 separator 后，复制、选区与页内查找表现如何？

`separator` 通过 CSS 生成内容渲染，因此整串/部分复制、双击选词与页内查找仍以原始连续 `value` 为准。选区高亮只覆盖文字而不覆盖分隔符本身，屏幕阅读器会将其作为可见内容朗读。只有一组时或行尾不会渲染分隔符。

### 字体、换行与数字对齐有哪些默认行为？

`<web-ui-grouped-text>` 为只读展示组件，字体、字号、颜色与行高全部继承宿主，同时默认启用 `font-variant-numeric: tabular-nums`（保持跨浏览器数字等宽）与 `white-space: nowrap`（窄容器中不拆断长串）。传入数字时请先转为字符串再赋给 `value`。
