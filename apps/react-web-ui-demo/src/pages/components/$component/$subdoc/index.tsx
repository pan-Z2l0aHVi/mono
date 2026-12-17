import { findComponentSubdoc } from '@greypan/doc-demo-kit/web-ui-catalog'
import { createFileRoute, notFound } from '@tanstack/react-router'

import ExampleDoc from '@/components/example-doc'

function SubComponent() {
  const { subdoc } = Route.useRouteContext()
  return <ExampleDoc component={subdoc.doc} />
}

export const Route = createFileRoute('/components/$component/$subdoc/')({
  beforeLoad: ({ params }) => {
    const subdoc = findComponentSubdoc(params.component, params.subdoc)
    if (!subdoc) throw notFound()
    return { subdoc }
  },
  component: SubComponent
})
