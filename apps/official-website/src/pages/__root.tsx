import appScrollbarsOptions from '@greypan/app-scrollbars'
import { createRootRoute, Outlet } from '@tanstack/react-router'
import { useOverlayScrollbars } from 'overlayscrollbars-react'
import { useEffect } from 'react'

import { NotFound } from './-components/not-found'

function RootLayout() {
  const [initPageScrollbars] = useOverlayScrollbars({ options: appScrollbarsOptions })

  useEffect(() => {
    initPageScrollbars(document.body)
  }, [initPageScrollbars])

  return (
    <div className="min-h-screen bg-[var(--site-bg)] text-[var(--site-ink)] transition-colors duration-200">
      <Outlet />
    </div>
  )
}

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFound
})
