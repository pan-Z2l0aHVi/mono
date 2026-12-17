import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-button onClick={() => setOpen(true)}>Open dialog</web-ui-button>
      <web-ui-dialog open={open} heading="Confirm action" onopen-change={event => setOpen(event.detail.open)}>
        <p className="m-0">This cannot be undone. Continue anyway?</p>
        <web-ui-button slot="footer" full variant="secondary" onClick={() => setOpen(false)}>
          Cancel
        </web-ui-button>
        <web-ui-button slot="footer" full variant="danger" onClick={() => setOpen(false)}>
          Delete
        </web-ui-button>
      </web-ui-dialog>
    </div>
  )
}
