export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle
        aria-label="Large success ring"
        className="[--wui-progress-circle-size:72px] [--wui-progress-circle-font-size:16px] [--wui-progress-circle-stroke-width:14] [--wui-progress-circle-fill-color:var(--wui-color-success)]"
        value={84}
        showValue
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Thin butt-cap ring"
        className="[--wui-progress-circle-size:64px] [--wui-progress-circle-stroke-width:4] [--wui-progress-circle-linecap:butt]"
        value={56}
        showValue
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Large warning pie"
        variant="pie"
        className="[--wui-progress-circle-size:64px] [--wui-progress-circle-fill-color:var(--wui-color-warning)]"
        value={60}
      ></web-ui-progress-circle>
    </div>
  )
}
