export default function Demo() {
  return (
    <div className="flex w-full max-w-full flex-wrap items-center gap-3">
      <web-ui-input-number
        value={12}
        className="max-w-full [--wui-input-number-width:280px]"
        aria-label="Wide number input"
      ></web-ui-input-number>
      <web-ui-input-number
        value={12}
        className="[--wui-input-number-width:120px]"
        aria-label="Narrow number input"
      ></web-ui-input-number>
    </div>
  )
}
