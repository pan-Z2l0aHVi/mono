export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-select aria-label="Glass variant" variant="glass" placeholder="Glass (default)">
        <web-ui-option value="a" label="Option A"></web-ui-option>
        <web-ui-option value="b" label="Option B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="Secondary variant" variant="secondary" placeholder="Secondary">
        <web-ui-option value="a" label="Option A"></web-ui-option>
        <web-ui-option value="b" label="Option B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="Ghost variant" variant="ghost" placeholder="Ghost">
        <web-ui-option value="a" label="Option A"></web-ui-option>
        <web-ui-option value="b" label="Option B"></web-ui-option>
      </web-ui-select>
    </div>
  )
}
