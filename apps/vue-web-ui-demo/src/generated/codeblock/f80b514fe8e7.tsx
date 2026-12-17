export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-1.5 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-5 shadow-xs">
      <web-ui-editable-text
        value="Q4 设计系统路线图"
        aria-label="文档标题"
        className="text-lg font-semibold text-(--wui-color-text)"
      ></web-ui-editable-text>
      <web-ui-editable-text
        value="点击任意一行就地编辑，文字排版会无感延续到编辑态"
        aria-label="文档副标题"
        className="text-sm text-(--wui-color-text-secondary)"
      ></web-ui-editable-text>
    </div>
  )
}
