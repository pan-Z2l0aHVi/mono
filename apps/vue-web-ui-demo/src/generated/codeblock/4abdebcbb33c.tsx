import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-button onClick={() => setOpen(true)}>打开对话框</web-ui-button>
      <web-ui-dialog open={open} heading="确认操作" onopen-change={event => setOpen(event.detail.open)}>
        <p className="m-0">此操作不可撤销，确定继续吗？</p>
        <web-ui-button slot="footer" full variant="secondary" onClick={() => setOpen(false)}>
          取消
        </web-ui-button>
        <web-ui-button slot="footer" full variant="danger" onClick={() => setOpen(false)}>
          删除
        </web-ui-button>
      </web-ui-dialog>
    </div>
  )
}
