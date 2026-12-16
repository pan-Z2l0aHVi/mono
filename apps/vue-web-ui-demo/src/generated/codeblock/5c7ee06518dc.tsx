export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <web-ui-progress-circle aria-label="环状进度 25%" value={25} showValue></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="环状进度 72%" value={72} showValue></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="饼状进度 40%" variant="pie" value={40}></web-ui-progress-circle>
      <web-ui-progress-circle aria-label="饼状进度 85%" variant="pie" value={85}></web-ui-progress-circle>
    </div>
  )
}
