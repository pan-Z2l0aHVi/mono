import { createFileRoute } from '@tanstack/react-router'

import component from './-components/home'

export const Route = createFileRoute('/home/')({
  staticData: {
    title: 'Home'
  },
  component
})
