# Dropdown Item

English | [简体中文](./dropdown-item.CN.md)

A menu item for `<web-ui-dropdown>` and `<web-ui-context-menu>`, supporting disabled states, `prefix`/`suffix` slots, and nested submenus.

## Samples

### Basic menu

Render menu items as children of the menu host, using `disabled` to keep an item visible but not selectable.

```tsx
export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        Actions
      </web-ui-button>
      <web-ui-dropdown-item value="edit">Edit</web-ui-dropdown-item>
      <web-ui-dropdown-item value="copy">Copy</web-ui-dropdown-item>
      <web-ui-dropdown-item value="delete" disabled>
        Delete
      </web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">Actions</web-ui-button>
    <web-ui-dropdown-item value="edit">Edit</web-ui-dropdown-item>
    <web-ui-dropdown-item value="copy">Copy</web-ui-dropdown-item>
    <web-ui-dropdown-item value="delete" disabled>Delete</web-ui-dropdown-item>
  </web-ui-dropdown>
</template>
```

### Icons and shortcuts

Use the `prefix` and `suffix` slots for icons and shortcut labels, and set `pl` to align plain-text items with items that have a prefix icon.

```tsx
import { lucideCopy, lucideTrash2 } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        File
      </web-ui-button>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideCopy}></web-ui-icon>Copy
        <span slot="suffix" className="opacity-40">
          ⌘C
        </span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item disabled>
        <web-ui-icon slot="prefix" size={14} icon={lucideTrash2}></web-ui-icon>Delete
      </web-ui-dropdown-item>
      <web-ui-dropdown-item pl="30px">Rename</web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">File</web-ui-button>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideCopy"></web-ui-icon>Copy
      <span slot="suffix" class="opacity-40">⌘C</span>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item disabled>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideTrash2"></web-ui-icon>Delete
    </web-ui-dropdown-item>
    <web-ui-dropdown-item pl="30px">Rename</web-ui-dropdown-item>
  </web-ui-dropdown>
</template>

<script setup lang="ts">
import { lucideCopy, lucideTrash2 } from '@greypan/web-ui/icons'
</script>
```

### Items with a submenu

Set `submenu` on an item and nest child items inside it to create a cascading submenu.

```tsx
export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        More
      </web-ui-button>
      <web-ui-dropdown-item value="undo">Undo</web-ui-dropdown-item>
      <web-ui-dropdown-item submenu>
        Export as
        <web-ui-dropdown-item value="pdf">PDF</web-ui-dropdown-item>
        <web-ui-dropdown-item value="png">PNG</web-ui-dropdown-item>
      </web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">More</web-ui-button>
    <web-ui-dropdown-item value="undo">Undo</web-ui-dropdown-item>
    <web-ui-dropdown-item submenu>
      Export as
      <web-ui-dropdown-item value="pdf">PDF</web-ui-dropdown-item>
      <web-ui-dropdown-item value="png">PNG</web-ui-dropdown-item>
    </web-ui-dropdown-item>
  </web-ui-dropdown>
</template>
```

### Custom size

Set `--wui-dropdown-item-height` on the dropdown or an individual item to customize row height.

```tsx
export default function Demo() {
  return (
    <web-ui-dropdown style={{ '--wui-dropdown-item-height': '44px' }}>
      <web-ui-button slot="trigger">Menu</web-ui-button>
      <web-ui-dropdown-item>Action</web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown style="--wui-dropdown-item-height: 44px"
    ><web-ui-button slot="trigger">Menu</web-ui-button
    ><web-ui-dropdown-item>Action</web-ui-dropdown-item></web-ui-dropdown
  >
</template>
```

## API

### Props

| Name       | Description                                                                                                 | Type      | Default |
| ---------- | ----------------------------------------------------------------------------------------------------------- | --------- | ------- |
| `disabled` | Disabled item: stays in the menu but cannot be selected; keyboard navigation and hover skip it.             | `boolean` | `false` |
| `pl`       | Left padding of the item, written as a CSS length; used to align items with and without a `prefix` icon.    | `string`  | `''`    |
| `value`    | The item's identifier, read by your app in the native `click`; the menu itself does not read it.            | `string`  | `''`    |
| `submenu`  | Acts as a submenu entry: nested menu items become the next level and an expand arrow is shown on the right. | `boolean` | `false` |

### Slots

| Name      | Description                                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------------- |
| `prefix`  | Icon or marker to the left of the text.                                                                                 |
| `default` | The item's text; also the host position of submenu items.                                                               |
| `suffix`  | Shortcut hints and the like to the right of the text; this position is taken by the expand arrow when `submenu` is set. |

### Methods

| Name          | Description                                                            |
| ------------- | ---------------------------------------------------------------------- |
| `focusItem()` | Focuses the menu item; focus is preserved across component boundaries. |

## FAQ

### How do I handle clicks and read value?

`<web-ui-dropdown-item>` dispatches no custom selection event, and the menu itself does not read `value`. Attach a native `click` listener on the item and read `value` (or text content) from the element directly.

### How does item height fall back across CSS variables?

`--wui-dropdown-item-height` falls back to `--wui-menu-item-height`, then to `--wui-control-size` (default `36px`). Setting any of them on the dropdown applies to all items inside it, or set it on an individual item to override a single row.

### What happens to the suffix slot when submenu is enabled?

When `submenu` is enabled, the right side of the item is reserved for the submenu expand arrow, replacing the position normally used by the `suffix` slot.
