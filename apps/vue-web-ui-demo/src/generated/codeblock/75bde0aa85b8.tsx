export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number value={5} min={0} max={10} aria-label="0 到 10"></web-ui-input-number>
      <web-ui-input-number value={20} min={0} max={100} step={5} aria-label="步进 5"></web-ui-input-number>
      <web-ui-input-number value={999} min={0} max={100} aria-label="越界钳制"></web-ui-input-number>
    </div>
  )
}
