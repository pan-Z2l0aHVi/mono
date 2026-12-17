# Empty

[English](./empty.md) | 简体中文

空状态占位组件，支持 `title`、`description` 与 `icon` / `action` 插槽，并通过 `--wui-empty-*` 变量自定义尺寸与配色。

## 示例

### 基础用法

传入 `title` 与 `description` 即可使用内置默认图形展示常见空态。

```tsx
export default function Demo() {
  return <web-ui-empty title="暂无数据" description="创建第一条记录后，这里会显示列表。"></web-ui-empty>
}
```

```vue
<template>
  <web-ui-empty title="暂无数据" description="创建第一条记录后，这里会显示列表。"></web-ui-empty>
</template>
```

### 文案段自动折叠

标题、描述与操作区三段各自按有无内容决定是否占位，空段自动折叠。

```tsx
export default function Demo() {
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      <web-ui-empty></web-ui-empty>
      <web-ui-empty title="只有标题"></web-ui-empty>
      <web-ui-empty description="这一段只有描述，标题位不会占位。"></web-ui-empty>
      <web-ui-empty>
        <web-ui-button slot="action" variant="primary">
          重新加载
        </web-ui-button>
      </web-ui-empty>
      <web-ui-empty title="标题加描述" description="两段文案位，没有别的。"></web-ui-empty>
      <web-ui-empty title="标题加操作">
        <web-ui-button slot="action" variant="primary">
          重新加载
        </web-ui-button>
      </web-ui-empty>
      <web-ui-empty description="描述加操作，没有标题行。">
        <web-ui-button slot="action" variant="primary">
          重新加载
        </web-ui-button>
      </web-ui-empty>
      <web-ui-empty title="三段齐全" description="标题、描述与操作区都占位。">
        <web-ui-button slot="action" variant="primary">
          重新加载
        </web-ui-button>
      </web-ui-empty>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full gap-3 sm:grid-cols-2">
    <web-ui-empty></web-ui-empty>
    <web-ui-empty title="只有标题"></web-ui-empty>
    <web-ui-empty description="这一段只有描述，标题位不会占位。"></web-ui-empty>
    <web-ui-empty>
      <web-ui-button slot="action" variant="primary">重新加载</web-ui-button>
    </web-ui-empty>
    <web-ui-empty title="标题加描述" description="两段文案位，没有别的。"></web-ui-empty>
    <web-ui-empty title="标题加操作">
      <web-ui-button slot="action" variant="primary">重新加载</web-ui-button>
    </web-ui-empty>
    <web-ui-empty description="描述加操作，没有标题行。">
      <web-ui-button slot="action" variant="primary">重新加载</web-ui-button>
    </web-ui-empty>
    <web-ui-empty title="三段齐全" description="标题、描述与操作区都占位。">
      <web-ui-button slot="action" variant="primary">重新加载</web-ui-button>
    </web-ui-empty>
  </div>
</template>
```

### 操作区

通过 `action` 插槽放置恢复操作的按钮入口。

```tsx
export default function Demo() {
  return (
    <web-ui-empty title="没有搜索结果" description="换个关键词，或者把筛选条件放宽一点。">
      <web-ui-button slot="action" variant="primary">
        清空筛选
      </web-ui-button>
    </web-ui-empty>
  )
}
```

```vue
<template>
  <web-ui-empty title="没有搜索结果" description="换个关键词，或者把筛选条件放宽一点。">
    <web-ui-button slot="action" variant="primary">清空筛选</web-ui-button>
  </web-ui-empty>
</template>
```

### Slot 内容

使用 `icon`、默认插槽、`description` 与 `action` 插槽自定义整组空态内容。

```tsx
import { lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-empty className="[--wui-empty-icon-size:51px]">
      <web-ui-icon slot="icon" icon={lucideSearch} size={51}></web-ui-icon>
      <strong>没有匹配的条目</strong>
      <span slot="description">试试更短的关键词，或者换一个筛选条件。</span>
      <div slot="action" className="flex items-center justify-center gap-3">
        <web-ui-button variant="secondary">清空筛选</web-ui-button>
        <web-ui-button variant="primary">返回列表</web-ui-button>
      </div>
    </web-ui-empty>
  )
}
```

```vue
<template>
  <web-ui-empty class="[--wui-empty-icon-size:51px]">
    <web-ui-icon slot="icon" :icon="lucideSearch" :size="51"></web-ui-icon>
    <strong>没有匹配的条目</strong>
    <span slot="description">试试更短的关键词，或者换一个筛选条件。</span>
    <div slot="action" class="flex items-center justify-center gap-3">
      <web-ui-button variant="secondary">清空筛选</web-ui-button>
      <web-ui-button variant="primary">返回列表</web-ui-button>
    </div>
  </web-ui-empty>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/web-ui/icons'
</script>
```

### 尺寸和颜色

组合设置图形尺寸、字号、颜色与留白等 `--wui-empty-*` 变量，以缩放或突出空态。

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col gap-3">
      <web-ui-empty
        className="[--wui-empty-icon-size:24px] [--wui-empty-title-font-size:14px] [--wui-empty-description-font-size:13px] [--wui-empty-min-height:120px] [--wui-empty-padding:20px_16px]"
        title="紧凑空态"
      ></web-ui-empty>
      <web-ui-empty title="默认空态"></web-ui-empty>
      <web-ui-empty
        className="[--wui-empty-icon-size:64px] [--wui-empty-title-font-size:20px] [--wui-empty-icon-color:var(--wui-color-accent)] [--wui-empty-icon-opacity:1]"
        title="醒目空态"
        description="颜色与深浅是两枚变量：换掉颜色，再让图形回到整颗原色。"
      ></web-ui-empty>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <web-ui-empty
      class="[--wui-empty-icon-size:24px] [--wui-empty-title-font-size:14px] [--wui-empty-description-font-size:13px] [--wui-empty-min-height:120px] [--wui-empty-padding:20px_16px]"
      title="紧凑空态"
    ></web-ui-empty>
    <web-ui-empty title="默认空态"></web-ui-empty>
    <web-ui-empty
      class="[--wui-empty-icon-size:64px] [--wui-empty-title-font-size:20px] [--wui-empty-icon-color:var(--wui-color-accent)] [--wui-empty-icon-opacity:1]"
      title="醒目空态"
      description="颜色与深浅是两枚变量：换掉颜色，再让图形回到整颗原色。"
    ></web-ui-empty>
  </div>
</template>
```

### 长文本

长标题、长描述与不可断 URL 会在 `--wui-empty-content-width` 内按 `overflow-wrap: anywhere` 自动折行。

```tsx
export default function Demo() {
  return (
    <web-ui-empty
      title="这一段标题写得很长，用来确认它在内容宽度里换行而不是把盒子顶宽"
      description="描述同样是一段长文案，里面放一个不会自然断开的长标识符 https://example.com/a-very-long-shared-resource-path-that-does-not-fit，用来看 overflow-wrap 的行为。"
    ></web-ui-empty>
  )
}
```

```vue
<template>
  <web-ui-empty
    title="这一段标题写得很长，用来确认它在内容宽度里换行而不是把盒子顶宽"
    description="描述同样是一段长文案，里面放一个不会自然断开的长标识符 https://example.com/a-very-long-shared-resource-path-that-does-not-fit，用来看 overflow-wrap 的行为。"
  ></web-ui-empty>
</template>
```

### 逐个覆盖变量

也可单独覆盖某几个 `--wui-empty-*` 变量，分别调整高度、图形、内容宽度或文字颜色。

```tsx
export default function Demo() {
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      <web-ui-empty
        className="[--wui-empty-min-height:120px] [--wui-empty-padding:16px_12px]"
        title="压住高度与内边距"
        description="这两枚够把空态从占位块压成一条提示。"
      ></web-ui-empty>

      <web-ui-empty
        className="[--wui-empty-icon-size:56px] [--wui-empty-icon-color:var(--wui-color-accent)]"
        title="图形放大并换色"
        description="只换颜色不碰 opacity，图形仍是默认的淡一档。"
      ></web-ui-empty>

      <web-ui-empty
        className="[--wui-empty-content-width:300px]"
        title="内容宽度收到 300px"
        description="标题、描述与操作区共用这一个宽度。"
      >
        <web-ui-button slot="action" variant="secondary">
          看看间距
        </web-ui-button>
      </web-ui-empty>

      <web-ui-empty
        className="[--wui-empty-title-color:var(--wui-color-accent)] [--wui-empty-description-color:var(--wui-color-text-tertiary)] [--wui-empty-title-font-size:20px]"
        title="标题与描述各自换色"
        description="颜色与字号是四条互不相干的通道。"
      ></web-ui-empty>
    </div>
  )
}
```

```vue
<template>
  <div class="grid w-full gap-3 sm:grid-cols-2">
    <web-ui-empty
      class="[--wui-empty-min-height:120px] [--wui-empty-padding:16px_12px]"
      title="压住高度与内边距"
      description="这两枚够把空态从占位块压成一条提示。"
    ></web-ui-empty>

    <web-ui-empty
      class="[--wui-empty-icon-size:56px] [--wui-empty-icon-color:var(--wui-color-accent)]"
      title="图形放大并换色"
      description="只换颜色不碰 opacity，图形仍是默认的淡一档。"
    ></web-ui-empty>

    <web-ui-empty
      class="[--wui-empty-content-width:300px]"
      title="内容宽度收到 300px"
      description="标题、描述与操作区共用这一个宽度。"
    >
      <web-ui-button slot="action" variant="secondary">看看间距</web-ui-button>
    </web-ui-empty>

    <web-ui-empty
      class="[--wui-empty-title-color:var(--wui-color-accent)] [--wui-empty-description-color:var(--wui-color-text-tertiary)] [--wui-empty-title-font-size:20px]"
      title="标题与描述各自换色"
      description="颜色与字号是四条互不相干的通道。"
    ></web-ui-empty>
  </div>
</template>
```

## API

### 属性

| 名称          | 说明       | 类型     | 默认值 |
| ------------- | ---------- | -------- | ------ |
| `title`       | 标题文字。 | `string` | `''`   |
| `description` | 描述文字。 | `string` | `''`   |

### Slot

| 名称          | 说明                                |
| ------------- | ----------------------------------- |
| `icon`        | 图形区内容，替代默认图标。          |
| `default`     | 标题内容，覆盖 `title` 属性。       |
| `description` | 描述内容，覆盖 `description` 属性。 |
| `action`      | 操作区内容，例如主按钮。            |

### CSS 自定义属性

| 名称                                | 说明                       | 默认值                       |
| ----------------------------------- | -------------------------- | ---------------------------- |
| `--wui-empty-min-height`            | 最小高度                   | `240px`                      |
| `--wui-empty-padding`               | 内边距                     | `32px 24px`                  |
| `--wui-empty-icon-size`             | 图形边长，盒与图形同尺寸   | `40px`                       |
| `--wui-empty-icon-color`            | 图形颜色（实色，不含透明） | `--wui-color-text-secondary` |
| `--wui-empty-icon-opacity`          | 图形整体深浅               | `0.72`                       |
| `--wui-empty-content-width`         | 标题/描述/操作区最大宽度   | `480px`                      |
| `--wui-empty-title-margin-top`      | 图标与首段文案之间的间距   | `16px`                       |
| `--wui-empty-title-font-size`       | 标题字号                   | `16px`                       |
| `--wui-empty-title-color`           | 标题颜色                   | `--wui-color-text`           |
| `--wui-empty-description-font-size` | 描述字号                   | `14px`                       |
| `--wui-empty-description-color`     | 描述颜色                   | `--wui-color-text-secondary` |
| `--wui-empty-action-margin-top`     | 操作区上方的间距           | `20px`                       |

## FAQ

### 为什么没有 size 属性，有哪些推荐的尺寸变量组合？

图形边长、最小高度、内边距与标题/描述字号是独立的 `--wui-empty-*` 变量，方便分别微调。需要整体缩放时可成组设置以下推荐组合（档位 / `--wui-empty-icon-size` / `--wui-empty-min-height` / `--wui-empty-padding` / `--wui-empty-title-font-size` / `--wui-empty-description-font-size`）：

- `40`：`29px` / `171px` / `23px 17px` / `14px` / `13px`
- `56`（默认）：`40px` / `240px` / `32px 24px` / `16px` / `14px`
- `72`：`51px` / `309px` / `41px 31px` / `16px` / `14px`

### 如何调整默认图形或自定义 icon 插槽的尺寸与颜色？

默认图形（`andrsrxn:inbox`）由 `--wui-empty-icon-color` 指定实色、由 `--wui-empty-icon-opacity`（默认 `0.72`）控制浅一档的透明感；需要完整原色时设置 `--wui-empty-icon-opacity: 1`。`--wui-empty-icon-opacity` 仅作用于默认图形，不影响 `icon` 插槽内容。放入 `icon` 插槽的自定义图形只会在 `--wui-empty-icon-size` 盒内居中而不会被缩放，传入 `<web-ui-icon>` 时请把它的 `size` 与 `--wui-empty-icon-size` 保持一致。

### 插槽如何覆盖属性，间距与布局有哪些注意点？

默认插槽会覆盖 `title`，`description` 插槽会覆盖 `description`。只要插槽内有指派节点（即使只是 `.sr-only` span），该段就会占位，图形区则始终占位。`action` 插槽仅提供上方 `--wui-empty-action-margin-top` 间距，放多个按钮时请自行包裹容器。组件本身不带外边距，多个空态并排时请用外层布局的 gap 分隔。

### 如何避免 title 属性触发浏览器原生 tooltip？

由于 `title` 同时是标准 HTML 属性，鼠标悬停时会触发浏览器原生 tooltip。改用默认插槽传入标题即可得到相同渲染效果，且不会出现原生提示。
