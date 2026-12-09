import { findComponentRoute, resolveLegacyComponentRedirect } from '@greypan/doc-demo-kit/web-ui-catalog'
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'

import ExampleDoc from '@/components/example-doc'

function Component() {
  const { entry } = Route.useRouteContext()
  return <ExampleDoc component={entry.slug} />
}

export const Route = createFileRoute('/components/$component/')({
  beforeLoad: ({ params }) => {
    const legacyRedirect = resolveLegacyComponentRedirect(params.component)
    if (legacyRedirect) {
      const [, , component, subdoc] = legacyRedirect.split('/')
      throw redirect({
        to: '/components/$component/$subdoc',
        params: { component: component!, subdoc: subdoc! },
        replace: true
      })
    }
    const entry = findComponentRoute(params.component)
    if (!entry) throw notFound()
    return { entry }
  },
  component: Component
})
