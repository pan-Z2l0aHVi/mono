export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-select aria-label="Glass 变体" variant="glass" placeholder="Glass（默认）">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="Secondary 变体" variant="secondary" placeholder="Secondary 浅灰">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="Ghost 变体" variant="ghost" placeholder="Ghost 无框">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
    </div>
  )
}
