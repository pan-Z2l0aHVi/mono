import { createFileRoute } from '@tanstack/react-router'

import { ComponentsOverview } from './-components/components-overview'

export const Route = createFileRoute('/components/')({
  staticData: { title: 'Components' },
  component: ComponentsOverview
})
