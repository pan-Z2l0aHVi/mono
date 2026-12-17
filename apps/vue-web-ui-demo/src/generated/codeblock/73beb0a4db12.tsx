import { radixIconsPanelLeftMinimized } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col items-start gap-4">
      <web-ui-collapse horizontal className="flex max-w-full items-center gap-2">
        <button
          type="button"
          className="inline-flex flex-none cursor-pointer items-center gap-2 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-2.5 text-sm font-medium text-(--wui-color-text) transition-colors hover:bg-(--wui-color-surface-control)"
        >
          <web-ui-icon icon={radixIconsPanelLeftMinimized} size={14}></web-ui-icon>
          Expand sidebar
        </button>
        <div slot="content" className="min-w-0">
          <div className="w-64 whitespace-nowrap p-3 text-sm">
            The content area expands along the width, and the trigger stays on the same row.
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse horizontal peek="120px" className="flex max-w-full items-center gap-2">
        <button
          type="button"
          className="inline-flex flex-none cursor-pointer items-center gap-2 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-2.5 text-sm font-medium text-(--wui-color-text) transition-colors hover:bg-(--wui-color-surface-control)"
        >
          Horizontal peek
        </button>
        <div slot="content" className="min-w-0">
          <div className="w-64 whitespace-nowrap p-3 text-sm">
            When closed it exposes 120px of width, with the fade on the right edge.
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
