export declare enum Command {
  $zero = '',
  CommandAddResource = 'add-resource',
  CommandImportFromClipboard = 'import-from-clipboard',
  CommandImportFromLink = 'import-from-link',
  CommandToggleSidebar = 'toggle-sidebar',
  CommandToggleFilterBar = 'toggle-filter-bar',
  CommandFocusSearch = 'focus-search',
  CommandNavigateBack = 'navigate-back',
  CommandNavigateForward = 'navigate-forward',
  CommandOpenSettings = 'open-settings',
  CommandOpenExtensions = 'open-extensions',
  CommandCheckForUpdates = 'check-for-updates',
  CommandOpenWebsite = 'open-website',
  CommandOpenDocumentation = 'open-documentation',
  CommandReloadWindow = 'reload-window',
  CommandCopyAsPlainText = 'copy-as-plain-text',
  CommandPasteAsPlainText = 'paste-as-plain-text',
  CommandMaximiseWindow = 'maximise-window',
  CommandToggleWindowMode = 'toggle-window-mode',
  CommandZoomIn = 'zoom-in',
  CommandZoomOut = 'zoom-out',
  CommandZoomReset = 'zoom-reset'
}

export interface MenuCommand {
  command: Command
  payload: Record<string, string | undefined>
}

export interface MenuItem {
  label: string
  separator?: boolean
  disabled?: boolean
  accelerator?: string
  command?: Command
  role?: string
  children?: MenuItem[]
}
