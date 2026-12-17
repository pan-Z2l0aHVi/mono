import { lucideInfo } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-tooltip>
        <web-ui-button icon variant="ghost" aria-label="View shortcuts">
          <web-ui-icon icon={lucideInfo}></web-ui-icon>
        </web-ui-button>
        <div slot="content" className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Keyboard shortcuts</span>
          <span>
            Press <kbd className="rounded border border-(--wui-color-border) px-1 font-mono text-xs">⌘K</kbd> to open
            the command palette
          </span>
        </div>
      </web-ui-tooltip>
      <span className="text-sm text-(--wui-color-text-secondary)">Hover over the icon button</span>
    </div>
  )
}
