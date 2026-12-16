export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle aria-label="步骤进度" aria-valuetext="已完成 3 / 5 步" max={5} value={3}>
        3/5
      </web-ui-progress-circle>
      <web-ui-progress-circle
        aria-label="存储配额"
        aria-valuetext="已用 192 GB，共 256 GB"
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
