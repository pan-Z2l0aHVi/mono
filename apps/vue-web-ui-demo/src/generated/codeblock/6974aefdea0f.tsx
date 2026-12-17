export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-popover trigger="focus">
        <web-ui-button slot="trigger" variant="secondary">
          键盘聚焦
        </web-ui-button>
        <div className="max-w-xs text-sm">Tab 聚焦到按钮时打开，焦点离开后关闭；鼠标点击不会打开。</div>
      </web-ui-popover>
      <web-ui-popover trigger="click focus" placement="top">
        <web-ui-button slot="trigger" variant="secondary">
          点击或聚焦
        </web-ui-button>
        <div className="max-w-xs text-sm">点击可切换开关，键盘聚焦时直接打开。</div>
      </web-ui-popover>
    </div>
  )
}
