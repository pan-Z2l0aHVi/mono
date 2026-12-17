export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle
        aria-label="Centered value"
        value={68}
        showValue
        valuePlacement="center"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Left value"
        value={68}
        showValue
        valuePlacement="left"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Right value"
        value={68}
        showValue
        valuePlacement="right"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Top value"
        variant="pie"
        value={68}
        showValue
        valuePlacement="top"
        className="pb-5"
      ></web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Bottom value"
        variant="pie"
        value={68}
        showValue
        valuePlacement="bottom"
        className="pt-5"
      ></web-ui-progress-circle>
    </div>
  )
}
