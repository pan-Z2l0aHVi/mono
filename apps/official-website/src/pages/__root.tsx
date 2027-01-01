import { createRootRoute, Outlet } from '@tanstack/react-router'

import { NotFound } from './-components/not-found'

function RootLayout() {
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
