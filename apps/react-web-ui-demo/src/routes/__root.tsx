import { routeExampleDocs } from '@greypan/doc-demo-kit/web-ui-catalog'
import { createRootRoute } from '@tanstack/react-router'

import { NotFound } from '@/components/not-found'
import { Root } from '@/components/root'
import { ensureExampleDocs } from '@/i18n/locale'
import { handleRouteLoadFailure } from '@/router/guards'

export const Route = createRootRoute({
  beforeLoad: async ({ location, preload }) => {
    const docs = routeExampleDocs(location.pathname)
    if (docs.length > 0) {
      try {
        await ensureExampleDocs(docs)
      } catch (error) {
        if (preload) throw error
        handleRouteLoadFailure(error)
      }
    }
  },
  component: Root,
  notFoundComponent: NotFound
})
