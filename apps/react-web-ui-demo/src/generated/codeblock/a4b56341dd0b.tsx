import { lucideFile, lucideFolder } from '@greypan/web-ui/icons'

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
        <div className="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs">
          <web-ui-icon icon={lucideFile} size={18} className="text-(--wui-color-text-secondary)"></web-ui-icon>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-(--wui-color-text)">Quick actions</span>
            <span className="text-xs text-(--wui-color-text-secondary)">Right-click · compact menu</span>
          </div>
        </div>
        <web-ui-dropdown-item>Rename</web-ui-dropdown-item>
        <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
        <web-ui-dropdown-item>Delete</web-ui-dropdown-item>
      </web-ui-context-menu>

      <web-ui-context-menu className="w-full">
        <div className="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs">
          <web-ui-icon icon={lucideFolder} size={18} className="text-(--wui-color-text-secondary)"></web-ui-icon>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-(--wui-color-text)">Workspace folder</span>
            <span className="text-xs text-(--wui-color-text-secondary)">Right-click · scrolls past 280px</span>
          </div>
        </div>
        {actions.map(action => (
          <web-ui-dropdown-item key={action}>{action}</web-ui-dropdown-item>
        ))}
      </web-ui-context-menu>
    </div>
  )
}
