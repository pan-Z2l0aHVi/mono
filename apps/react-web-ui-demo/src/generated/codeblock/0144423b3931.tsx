export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-autocomplete aria-label="Glass 变体" variant="glass" placeholder="Glass（默认）">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete aria-label="Secondary 变体" variant="secondary" placeholder="Secondary 浅灰">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete aria-label="Ghost 变体" variant="ghost" placeholder="Ghost 无框">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
    </div>
  )
}
