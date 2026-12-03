export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number value={5} disabled aria-label="Disabled number input"></web-ui-input-number>
      <web-ui-input-number value={5} readonly aria-label="Readonly number input"></web-ui-input-number>
    </div>
  )
}
