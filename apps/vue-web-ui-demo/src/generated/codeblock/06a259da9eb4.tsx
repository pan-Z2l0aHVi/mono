export default function Demo() {
  return (
    <web-ui-autocomplete aria-label="搜索框架" clearable autocomplete="off" placeholder="搜索">
      <span slot="prefix">🔍</span>
      <span slot="suffix">⌘K</span>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-autocomplete>
  )
}
