export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle aria-label="Step progress" aria-valuetext="3 of 5 steps completed" max={5} value={3}>
        3/5
      </web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="Storage quota"
        aria-valuetext="192 GB of 256 GB used"
        variant="pie"
        max={256}
        value={192}
        valuePlacement="right"
      >
        192 / 256 GB
      </web-ui-progress-circle>
    </div>
  )
}
