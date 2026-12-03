export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-select aria-label="左对齐" variant="ghost" align="left" placeholder="靠左（默认）">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="居中对齐" variant="ghost" align="center" placeholder="居中对齐">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="右对齐" variant="ghost" align="right" placeholder="靠右紧靠箭头">
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="选项 B"></web-ui-option>
      </web-ui-select>
    </div>
  )
}
