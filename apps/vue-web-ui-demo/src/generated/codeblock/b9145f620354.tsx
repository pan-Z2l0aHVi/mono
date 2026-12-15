import { useState } from 'react'

export default function Demo() {
  const [overlay, setOverlay] = useState(true)
  const [collapsed, setCollapsed] = useState(false)
  const [width, setWidth] = useState('220px')
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col gap-3">
      <div className="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]">
        <web-ui-layout
          header-glow
          sidebar-collapsible
          sidebar-resizable
          sidebar-min-width="160px"
          sidebar-max-width="320px"
          sidebarOverlay={overlay}
          sidebarCollapsed={collapsed}
          sidebarWidth={width}
          sidebarOpen={open}
          onsidebar-collapsed-change={event => setCollapsed(event.detail.collapsed)}
          onsidebar-width-change={event => setWidth(event.detail.width)}
          onsidebar-open-change={event => setOpen(event.detail.open)}
        >
          <div slot="header" className="flex items-center justify-between px-4 py-2 text-sm font-medium">
            <span>Header (auto-offset)</span>
            <span className="text-xs text-(--wui-color-text-secondary)">
              {overlay ? 'sidebar-overlay' : 'standard'}
            </span>
          </div>
          <nav slot="sidebar" className="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
            <span className="truncate rounded-md p-2 text-sm">Canvas</span>
            <span className="truncate rounded-md p-2 text-sm">Layers</span>
            <span className="truncate rounded-md p-2 text-sm">Nodes</span>
          </nav>
          <div
            className="flex min-h-[380px] items-center justify-center p-6"
            style={{
              paddingLeft: 'calc(var(--wui-layout-sidebar-inset, 0px) + 24px)',
              backgroundImage:
                'radial-gradient(circle at 20% 25%, color-mix(in srgb, var(--wui-color-accent) 22%, transparent), transparent 55%), radial-gradient(color-mix(in srgb, var(--wui-color-border) 80%, transparent) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 20px 20px'
            }}
          >
            <div className="max-w-xs rounded-xl border border-(--wui-color-border) bg-(--wui-color-surface)/90 p-4 text-center shadow-sm backdrop-blur-md">
              <p className="m-0 text-sm font-medium">Full-bleed canvas</p>
              <p className="mt-1 mb-0 text-xs text-(--wui-color-text-secondary)">
                The background extends behind the floating sidebar, while this card centers in the unobstructed area via{' '}
                <code>--wui-layout-sidebar-inset</code>.
              </p>
            </div>
          </div>
        </web-ui-layout>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm text-(--wui-color-text-secondary)">
        <web-ui-button onClick={() => setOverlay(prev => !prev)}>
          {overlay ? 'Disable sidebar-overlay' : 'Enable sidebar-overlay'}
        </web-ui-button>
        <span>
          sidebar-overlay: {overlay ? 'true' : 'false'} · width: {collapsed ? '60px' : width}
        </span>
      </div>
    </div>
  )
}
