export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle
        aria-label="居中显示"
        value={68}
        showValue
        valuePlacement="center"
      ></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="左侧显示" value={68} showValue valuePlacement="left"></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="右侧显示"
        value={68}
        showValue
        valuePlacement="right"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="上方显示"
        variant="pie"
        value={68}
        showValue
        valuePlacement="top"
        className="pb-5"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="下方显示"
        variant="pie"
        value={68}
        showValue
        valuePlacement="bottom"
        className="pt-5"
      ></web-ui-progress-circle>
    </div>
  )
}
