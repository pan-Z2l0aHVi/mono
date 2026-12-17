export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-1.5 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-5 shadow-xs">
      <web-ui-editable-text
        value="Q4 Design System Roadmap"
        aria-label="Document title"
        className="text-lg font-semibold text-(--wui-color-text)"
      ></web-ui-editable-text>
      <web-ui-editable-text
        value="Click either line to edit in place — typography carries smoothly into edit mode"
        aria-label="Document subtitle"
        className="text-sm text-(--wui-color-text-secondary)"
      ></web-ui-editable-text>
    </div>
  )
}
