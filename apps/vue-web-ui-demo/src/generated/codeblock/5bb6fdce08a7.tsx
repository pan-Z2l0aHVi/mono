export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number variant="glass" value={12} aria-label="Glass variant"></web-ui-input-number>
      <web-ui-input-number variant="secondary" value={12} aria-label="Secondary variant"></web-ui-input-number>
      <web-ui-input-number variant="ghost" value={12} aria-label="Ghost variant"></web-ui-input-number>
    </div>
  )
}
