export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-select aria-label="Left aligned" variant="ghost" align="left" placeholder="Left (default)">
        <web-ui-option value="a" label="Option A"></web-ui-option>
        <web-ui-option value="b" label="Option B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="Center aligned" variant="ghost" align="center" placeholder="Centered">
        <web-ui-option value="a" label="Option A"></web-ui-option>
        <web-ui-option value="b" label="Option B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="Right aligned" variant="ghost" align="right" placeholder="Right next to arrow">
        <web-ui-option value="a" label="Option A"></web-ui-option>
        <web-ui-option value="b" label="Option B"></web-ui-option>
      </web-ui-select>
    </div>
  )
}
