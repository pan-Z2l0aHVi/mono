# Empty

English | [简体中文](./empty.CN.md)

An empty-state placeholder with optional `title`, `description`, `icon`, and `action` areas, styled via `--wui-empty-*` CSS custom properties.

## Samples

### Basic

Pass `title` and `description` for a standard empty state with the built-in default icon.

```tsx
export default function Demo() {
  return <web-ui-empty title="No data yet" description="The list appears here once a record is created."></web-ui-empty>
}
```

```vue
<template>
  <web-ui-empty title="No data yet" description="The list appears here once a record is created."></web-ui-empty>
</template>
```

### Collapsing copy slots

Title, description, and action segments each render and take space only when they have content.

```tsx
export default function Demo() {
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      <web-ui-empty></web-ui-empty>
      <web-ui-empty title="Only the title"></web-ui-empty>
      <web-ui-empty description="This section only has a description, so no title space is reserved."></web-ui-empty>
      <web-ui-empty>
        <web-ui-button slot="action" variant="primary">
          Reload
        </web-ui-button>
      </web-ui-empty>
      <web-ui-empty title="Title and description" description="The two copy segments, nothing else."></web-ui-empty>
      <web-ui-empty title="Title plus an action">
        <web-ui-button slot="action" variant="primary">
          Reload
        </web-ui-button>
      </web-ui-empty>
      <web-ui-empty description="Description plus an action, no title line.">
        <web-ui-button slot="action" variant="primary">
          Reload
        </web-ui-button>
      </web-ui-empty>
      <web-ui-empty title="The full set" description="All three segments take space.">
        <web-ui-button slot="action" variant="primary">
          Reload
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
    <web-ui-empty title="Only the title"></web-ui-empty>
    <web-ui-empty description="This section only has a description, so no title space is reserved."></web-ui-empty>
    <web-ui-empty>
      <web-ui-button slot="action" variant="primary">Reload</web-ui-button>
    </web-ui-empty>
    <web-ui-empty title="Title and description" description="The two copy segments, nothing else."></web-ui-empty>
    <web-ui-empty title="Title plus an action">
      <web-ui-button slot="action" variant="primary">Reload</web-ui-button>
    </web-ui-empty>
    <web-ui-empty description="Description plus an action, no title line.">
      <web-ui-button slot="action" variant="primary">Reload</web-ui-button>
    </web-ui-empty>
    <web-ui-empty title="The full set" description="All three segments take space.">
      <web-ui-button slot="action" variant="primary">Reload</web-ui-button>
    </web-ui-empty>
  </div>
</template>
```

### Action area

Use the `action` slot to provide a recovery button or call to action.

```tsx
export default function Demo() {
  return (
    <web-ui-empty title="No search results" description="Try another keyword, or loosen the filters a little.">
      <web-ui-button slot="action" variant="primary">
        Clear filters
      </web-ui-button>
    </web-ui-empty>
  )
}
```

```vue
<template>
  <web-ui-empty title="No search results" description="Try another keyword, or loosen the filters a little.">
    <web-ui-button slot="action" variant="primary">Clear filters</web-ui-button>
  </web-ui-empty>
</template>
```

### Slot content

Replace the graphic, title, description, and action areas with custom markup using the `icon`, default, `description`, and `action` slots.

```tsx
import { lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-empty className="[--wui-empty-icon-size:64px]">
      <web-ui-icon slot="icon" icon={lucideSearch} size={64}></web-ui-icon>
      <strong>No matching entries</strong>
      <span slot="description">Try a shorter keyword, or switch to another filter.</span>
      <div slot="action" className="flex items-center justify-center gap-3">
        <web-ui-button variant="secondary">Clear filters</web-ui-button>
        <web-ui-button variant="primary">Back to list</web-ui-button>
      </div>
    </web-ui-empty>
  )
}
```

```vue
<template>
  <web-ui-empty class="[--wui-empty-icon-size:64px]">
    <web-ui-icon slot="icon" :icon="lucideSearch" :size="64"></web-ui-icon>
    <strong>No matching entries</strong>
    <span slot="description">Try a shorter keyword, or switch to another filter.</span>
    <div slot="action" class="flex items-center justify-center gap-3">
      <web-ui-button variant="secondary">Clear filters</web-ui-button>
      <web-ui-button variant="primary">Back to list</web-ui-button>
    </div>
  </web-ui-empty>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/web-ui/icons'
</script>
```

### Size and color

Combine `--wui-empty-*` variables for icon size, typography, color, and spacing to scale or emphasize the empty state.

```tsx
export default function Demo() {
  return (
    <div className="flex flex-col gap-3">
      <web-ui-empty
        className="[--wui-empty-icon-size:36px] [--wui-empty-title-font-size:14px] [--wui-empty-description-font-size:13px] [--wui-empty-min-height:120px] [--wui-empty-padding:20px_16px]"
        title="Compact empty state"
      ></web-ui-empty>
      <web-ui-empty title="Default empty state"></web-ui-empty>
      <web-ui-empty
        className="[--wui-empty-icon-size:64px] [--wui-empty-title-font-size:20px] [--wui-empty-icon-color:var(--wui-color-accent)] [--wui-empty-icon-opacity:1]"
        title="Emphasized empty state"
        description="Color and depth are two separate variables: replace the color, then bring the graphic back to its full color."
      ></web-ui-empty>
    </div>
  )
}
```

```vue
<template>
  <div class="flex flex-col gap-3">
    <web-ui-empty
      class="[--wui-empty-icon-size:36px] [--wui-empty-title-font-size:14px] [--wui-empty-description-font-size:13px] [--wui-empty-min-height:120px] [--wui-empty-padding:20px_16px]"
      title="Compact empty state"
    ></web-ui-empty>
    <web-ui-empty title="Default empty state"></web-ui-empty>
    <web-ui-empty
      class="[--wui-empty-icon-size:64px] [--wui-empty-title-font-size:20px] [--wui-empty-icon-color:var(--wui-color-accent)] [--wui-empty-icon-opacity:1]"
      title="Emphasized empty state"
      description="Color and depth are two separate variables: replace the color, then bring the graphic back to its full color."
    ></web-ui-empty>
  </div>
</template>
```

### Long copy

Long titles, descriptions, and unbroken URLs wrap within `--wui-empty-content-width` using `overflow-wrap: anywhere`.

```tsx
export default function Demo() {
  return (
    <web-ui-empty
      title="This title is deliberately long, to confirm it wraps within the content width instead of widening the box"
      description="The description is long copy too, and holds an identifier that does not break naturally, https://example.com/a-very-long-shared-resource-path-that-does-not-fit, to show overflow-wrap."
    ></web-ui-empty>
  )
}
```

```vue
<template>
  <web-ui-empty
    title="This title is deliberately long, to confirm it wraps within the content width instead of widening the box"
    description="The description is long copy too, and holds an identifier that does not break naturally, https://example.com/a-very-long-shared-resource-path-that-does-not-fit, to show overflow-wrap."
  ></web-ui-empty>
</template>
```

### Overriding one variable at a time

Override individual `--wui-empty-*` variables to tune height, icon size, content width, or text colors independently.

```tsx
export default function Demo() {
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      <web-ui-empty
        className="[--wui-empty-min-height:120px] [--wui-empty-padding:16px_12px]"
        title="Height and padding squeezed"
        description="These two are enough to squeeze the empty state from a placeholder block into a single hint."
      ></web-ui-empty>

      <web-ui-empty
        className="[--wui-empty-icon-size:64px] [--wui-empty-icon-color:var(--wui-color-accent)]"
        title="Graphic enlarged and recolored"
        description="Changing only the color leaves opacity alone, so the graphic keeps the default lighter step."
      ></web-ui-empty>

      <web-ui-empty
        className="[--wui-empty-content-width:300px]"
        title="Content width constrained to 300px"
        description="Title, description, and action area share this one width."
      >
        <web-ui-button slot="action" variant="secondary">
          Check the gaps
        </web-ui-button>
      </web-ui-empty>

      <web-ui-empty
        className="[--wui-empty-title-color:var(--wui-color-accent)] [--wui-empty-description-color:var(--wui-color-text-tertiary)] [--wui-empty-title-font-size:20px]"
        title="Title and description recolored separately"
        description="Color and font size are four unrelated channels."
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
      title="Height and padding squeezed"
      description="These two are enough to squeeze the empty state from a placeholder block into a single hint."
    ></web-ui-empty>

    <web-ui-empty
      class="[--wui-empty-icon-size:64px] [--wui-empty-icon-color:var(--wui-color-accent)]"
      title="Graphic enlarged and recolored"
      description="Changing only the color leaves opacity alone, so the graphic keeps the default lighter step."
    ></web-ui-empty>

    <web-ui-empty
      class="[--wui-empty-content-width:300px]"
      title="Content width constrained to 300px"
      description="Title, description, and action area share this one width."
    >
      <web-ui-button slot="action" variant="secondary">Check the gaps</web-ui-button>
    </web-ui-empty>

    <web-ui-empty
      class="[--wui-empty-title-color:var(--wui-color-accent)] [--wui-empty-description-color:var(--wui-color-text-tertiary)] [--wui-empty-title-font-size:20px]"
      title="Title and description recolored separately"
      description="Color and font size are four unrelated channels."
    ></web-ui-empty>
  </div>
</template>
```

## API

### Props

| Name          | Description       | Type     | Default |
| ------------- | ----------------- | -------- | ------- |
| `title`       | Title text.       | `string` | `''`    |
| `description` | Description text. | `string` | `''`    |

### Slots

| Name          | Description                                                 |
| ------------- | ----------------------------------------------------------- |
| `icon`        | Graphic area content, replacing the default icon.           |
| `default`     | Title content, overriding the `title` property.             |
| `description` | Description content, overriding the `description` property. |
| `action`      | Action area content, such as a primary button.              |

### CSS Custom Properties

| Name                                | Description                                            | Default                      |
| ----------------------------------- | ------------------------------------------------------ | ---------------------------- |
| `--wui-empty-min-height`            | Minimum height                                         | `240px`                      |
| `--wui-empty-padding`               | Padding                                                | `32px 24px`                  |
| `--wui-empty-icon-size`             | Graphic edge length, shared by the box and the glyph   | `48px`                       |
| `--wui-empty-icon-color`            | Graphic color (solid, opaque)                          | `--wui-color-text-secondary` |
| `--wui-empty-icon-opacity`          | Overall depth of the graphic                           | `0.72`                       |
| `--wui-empty-content-width`         | Maximum width of the title / description / action area | `480px`                      |
| `--wui-empty-title-margin-top`      | Gap between the icon and the first copy segment        | `16px`                       |
| `--wui-empty-title-font-size`       | Title font size                                        | `16px`                       |
| `--wui-empty-title-color`           | Title color                                            | `--wui-color-text`           |
| `--wui-empty-description-font-size` | Description font size                                  | `14px`                       |
| `--wui-empty-description-color`     | Description color                                      | `--wui-color-text-secondary` |
| `--wui-empty-action-margin-top`     | Gap above the action area                              | `20px`                       |

## FAQ

### Why is there no size prop, and what variable presets work well together?

Graphic size, minimum height, padding, and title/description font sizes are independent `--wui-empty-*` variables so you can tune each axis freely. To scale the whole empty state proportionally, set them together using these recommended presets (`step` / `--wui-empty-icon-size` / `--wui-empty-min-height` / `--wui-empty-padding` / `--wui-empty-title-font-size` / `--wui-empty-description-font-size`):

- `36`: `36px` / `180px` / `24px 18px` / `14px` / `13px`
- `48` (default): `48px` / `240px` / `32px 24px` / `16px` / `14px`
- `64`: `64px` / `320px` / `43px 32px` / `16px` / `14px`

### How do I size and color the default icon or a custom icon slot?

The default icon (`andrsrxn:inbox`) uses `--wui-empty-icon-color` for its solid color and `--wui-empty-icon-opacity` (default `0.72`) for its lighter tone; set `--wui-empty-icon-opacity: 1` for full color. `--wui-empty-icon-opacity` only applies to the default icon, not content in the `icon` slot. Custom graphics in the `icon` slot are centered inside the `--wui-empty-icon-size` box without being scaled, so give a slotted `<web-ui-icon>` a matching `size`.

### How do slots override props, and how does spacing work?

The default slot overrides `title`, and the `description` slot overrides `description`. Any assigned node (including a `.sr-only` span) counts as content and reserves that segment's space, while the graphic area always takes space. The `action` slot only adds `--wui-empty-action-margin-top` above it—wrap multiple action buttons in your own flex container. The component has no outer margin, so use parent layout gaps when placing multiple empty states together.

### How do I prevent the browser tooltip caused by the title attribute?

Because `title` is also a standard HTML attribute, hovering displays a native browser tooltip. Pass the heading text via the default slot instead of the `title` attribute to render the same title without a tooltip.
