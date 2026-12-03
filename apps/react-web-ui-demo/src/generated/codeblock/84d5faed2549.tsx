export default function Demo() {
  return (
    <web-ui-autocomplete aria-label="Search frameworks" clearable autocomplete="off" placeholder="Search">
      <span slot="prefix">🔍</span>
      <span slot="suffix">⌘K</span>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-autocomplete>
  )
}
