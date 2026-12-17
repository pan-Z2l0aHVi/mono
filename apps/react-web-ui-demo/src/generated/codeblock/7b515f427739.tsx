import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [open, setOpen] = useState(true)
  const [rows, setRows] = useState(['第 1 行'])

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <web-ui-button
          variant="secondary"
          onClick={() => setRows(current => [...current, `第 ${current.length + 1} 行`])}
        >
          加一行
        </web-ui-button>
        <web-ui-button
          variant="secondary"
          disabled={rows.length === 1}
          onClick={() => setRows(current => current.slice(0, -1))}
        >
          删一行
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">行数：{rows.length}</output>
      </div>

      <web-ui-collapse open={open} onopen-change={event => setOpen(event.detail.open)}>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>展开着改内容</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            {rows.map(row => (
              <p key={row} className="m-0">
                {row}
              </p>
            ))}
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
