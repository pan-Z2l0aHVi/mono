# Dropdown Header

English | [简体中文](./dropdown-header.CN.md)

A non-interactive group title that labels a section of menu items inside `<web-ui-dropdown>` or `<web-ui-context-menu>`.

## Samples

### Group title

Use group headers alongside dividers to label sections of a menu without interrupting keyboard navigation.

```tsx
export default function Demo() {
  return (
    <web-ui-dropdown>
      <web-ui-button slot="trigger" variant="secondary">
        More
      </web-ui-button>
      <web-ui-dropdown-header>Edit</web-ui-dropdown-header>
      <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
      <web-ui-dropdown-item>Paste</web-ui-dropdown-item>
      <web-ui-dropdown-divider></web-ui-dropdown-divider>
      <web-ui-dropdown-header>Dangerous actions</web-ui-dropdown-header>
      <web-ui-dropdown-item disabled>Delete</web-ui-dropdown-item>
    </web-ui-dropdown>
  )
}
```

```vue
<template>
  <web-ui-dropdown>
    <web-ui-button slot="trigger" variant="secondary">More</web-ui-button>
    <web-ui-dropdown-header>Edit</web-ui-dropdown-header>
    <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
    <web-ui-dropdown-item>Paste</web-ui-dropdown-item>
    <web-ui-dropdown-divider></web-ui-dropdown-divider>
    <web-ui-dropdown-header>Dangerous actions</web-ui-dropdown-header>
    <web-ui-dropdown-item disabled>Delete</web-ui-dropdown-item>
  </web-ui-dropdown>
</template>
```

## API

### Slots

| Name      | Description              |
| --------- | ------------------------ |
| `default` | Text of the group title. |
