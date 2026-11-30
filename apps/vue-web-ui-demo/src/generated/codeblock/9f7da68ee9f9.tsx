export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-textarea full variant="glass" placeholder="Glass（默认）"></web-ui-textarea>
      <web-ui-textarea full variant="secondary" placeholder="Secondary 浅灰填充"></web-ui-textarea>
      <web-ui-textarea
        full
        variant="ghost"
        aria-label="Ghost 多行文本"
        rows={3}
        value="Ghost 无边框形态，容器由外层负责"
      ></web-ui-textarea>
    </div>
  )
}
