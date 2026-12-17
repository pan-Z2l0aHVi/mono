# Grouped Text

English | [简体中文](./grouped-text.CN.md)

Displays long identifiers like card numbers, phone numbers, and amounts in visual groups while keeping select, copy, and in-page find working on the original continuous string.

## Samples

### Card number

Use `groups="card"` to split digits into 4-character groups with copy and in-page find matching the without spacing original string.

```tsx
const CARD = '6222021234567890'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">No grouping</div>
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
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">No grouping</div>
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

### Phone number

Use `groups="phone"` for 3-4-4 grouping, repeating the last group size for any remaining characters.

```tsx
const PHONE = '13800138000'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">11 digits: 3-4-4</div>
        <web-ui-grouped-text value={PHONE} groups="phone"></web-ui-grouped-text>
      </div>
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">
          With country code: the last size keeps repeating
        </div>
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
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">11 digits: 3-4-4</div>
      <web-ui-grouped-text :value="PHONE" groups="phone"></web-ui-grouped-text>
    </div>
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">With country code: the last size keeps repeating</div>
      <web-ui-grouped-text :value="`+86${PHONE}`" groups="phone"></web-ui-grouped-text>
    </div>
  </div>
</template>

<script setup lang="ts">
const PHONE = '13800138000'
</script>
```

### Amount

Use `groups="amount"` to group integer digits by 3 from the right while keeping the decimal point attached to the fractional part.

```tsx
export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">With a fraction</div>
        <web-ui-grouped-text value="1234567.89" groups="amount"></web-ui-grouped-text>
      </div>
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">Whole number</div>
        <web-ui-grouped-text value="98765432" groups="amount"></web-ui-grouped-text>
      </div>
      <div>
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">
          No fraction: the trailing dot belongs to the integer part
        </div>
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
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">With a fraction</div>
      <web-ui-grouped-text value="1234567.89" groups="amount"></web-ui-grouped-text>
    </div>
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">Whole number</div>
      <web-ui-grouped-text value="98765432" groups="amount"></web-ui-grouped-text>
    </div>
    <div>
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">
        No fraction: the trailing dot belongs to the integer part
      </div>
      <web-ui-grouped-text value="123456." groups="amount"></web-ui-grouped-text>
    </div>
  </div>
</template>
```

### Explicit group sizes

Pass comma- or space-separated sizes (or a number array) to `groups`, splitting safely on grapheme cluster boundaries.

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
        <div className="mb-1 text-xs text-(--wui-color-text-secondary)">Emoji kept whole: groups="2,2"</div>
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
      <div class="mb-1 text-xs text-(--wui-color-text-secondary)">Emoji kept whole: groups="2,2"</div>
      <web-ui-grouped-text :value="EMOJI.repeat(4)" groups="2,2"></web-ui-grouped-text>
    </div>
  </div>
</template>

<script setup lang="ts">
const ID = '110101199003078888'
const EMOJI = '\u{1F469}\u200D\u{1F4BB}'
</script>
```

### Gap width

Adjust group spacing with `--wui-grouped-text-gap` (default `0.25em`), which scales with font size.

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

### Separator

Set `separator` to display a visual delimiter between groups without adding it to copied text or in-page find.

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

### Props

| Name        | Description                                                                                                                                                                                                                                                                                                                    | Type                          | Default                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | ------------------------- |
| `value`     | The original continuous string to display. The component only reads it and never writes back; pass `Number` values as a string.                                                                                                                                                                                                | `string`                      | `''`                      |
| `groups`    | Group shape: a preset name (`'card'` for every 4, `'phone'` for 3-4-4, `'amount'` for 3 from the right), or the cluster count per group, `[4, 4, 4, 4]`. The string form of a size list, `"4,4,4,4"`, is accepted too. The array channel silently drops non-positive sizes, while an invalid string form drops the whole list. | `string \| readonly number[]` | `undefined` (no grouping) |
| `separator` | The delimiter shown between groups (e.g. `'-'`, `'·'`). Display only: rendered as generated content, never entering the text nodes, so copy, find and selection still yield the original continuous string. See "Separator".                                                                                                   | `string`                      | `''`, i.e. not rendered   |

### CSS Custom Properties

| Name                     | Description                                                                                                                                              | Default  |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `--wui-grouped-text-gap` | Width of the gap between groups, applied as the `letter-spacing` of each group's last grapheme cluster; see "Gap". Set on the component or any ancestor. | `0.25em` |

## FAQ

### What happens when groups is omitted, invalid, or shorter than the text?

When `groups` is omitted, empty, or invalid (such as `"cards"` or `"4,0"`), the component renders the entire string as a single ungrouped run instead of guessing a format. For an explicit size list, if characters remain after the last size, the last size repeats until the end so no character is dropped. Both string attributes (`groups="4,4,4,4"`) and array properties (`[4, 4, 4, 4]`) produce the same grouping.

### How do copy, selection, and in-page find behave with separator?

Because `separator` is rendered as CSS generated content, copying (full or partial), double-click word selection, and in-page find all operate on the original continuous `value`. Selection highlights only paint the text characters, not the separator itself, and screen readers may announce the visible separator. No separator is rendered when there is only one group or at the end of the line.

### How does grouped-text handle typography, wrapping, and numbers?

`<web-ui-grouped-text>` is a read-only display component that inherits font family, size, color, and line height from its host, while enforcing `font-variant-numeric: tabular-nums` (for consistent digit width across browsers) and `white-space: nowrap` (so narrow containers overflow rather than breaking mid-identifier). Pass numeric values as strings to `value`.
