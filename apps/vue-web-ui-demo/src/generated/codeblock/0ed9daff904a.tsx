export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-input-number aria-label="Basic number input"></web-ui-input-number>
      <web-ui-input-number value={12} aria-label="Initial value number input"></web-ui-input-number>
      <web-ui-input-number placeholder="pcs" value={0}></web-ui-input-number>
    </div>
  )
}
