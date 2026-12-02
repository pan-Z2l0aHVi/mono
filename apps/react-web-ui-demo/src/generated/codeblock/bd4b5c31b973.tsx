export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number value={5} disabled aria-label="禁用数字输入"></web-ui-input-number>
      <web-ui-input-number value={5} readonly aria-label="只读数字输入"></web-ui-input-number>
    </div>
  )
}
