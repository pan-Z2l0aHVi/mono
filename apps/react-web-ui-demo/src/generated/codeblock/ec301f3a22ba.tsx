export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-autocomplete variant="glass" placeholder="Glass（默认）">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete variant="secondary" placeholder="Secondary 浅灰">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete variant="ghost" placeholder="Ghost 无框">
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="vue" label="Vue"></web-ui-option>
      </web-ui-autocomplete>
    </div>
  )
}
