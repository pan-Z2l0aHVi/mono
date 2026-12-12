const actions = [
  'New File',
  'New Folder',
  'Rename',
  'Copy Path',
  'Copy Relative Path',
  'Reveal in Finder',
  'Open in Terminal',
  'Cut',
  'Copy',
  'Paste',
  'Format Document',
  'Find All References',
  'Open Timeline',
  'Delete'
]

export default function Demo() {
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      <web-ui-context-menu className="w-full">
        <div className="flex h-28 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)">
          Short menu (right-click, no scrollbar)
        </div>
        <web-ui-dropdown-item>Rename</web-ui-dropdown-item>
        <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
        <web-ui-dropdown-item>Delete</web-ui-dropdown-item>
      </web-ui-context-menu>

      <web-ui-context-menu className="w-full">
        <div className="flex h-28 w-full items-center justify-center rounded-xl border border-dashed border-(--wui-color-border) bg-(--wui-color-state-layer-hover) text-sm text-(--wui-color-text)">
          Long menu (right-click, scrolls past 280px)
        </div>
        {actions.map(action => (
          <web-ui-dropdown-item key={action}>{action}</web-ui-dropdown-item>
        ))}
      </web-ui-context-menu>
    </div>
  )
}
