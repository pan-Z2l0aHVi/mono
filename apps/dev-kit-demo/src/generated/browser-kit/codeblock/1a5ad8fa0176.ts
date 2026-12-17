import { defineBatchTrack, defineTracker } from '@greypan/browser-kit'

// --- 1. Core API usage ---
const logs: string[] = []
const tracker = defineTracker({
  url: '/api/track',
  persistenceKey: 'demo:tracker-sandbox',
  transport: async payload => {
    logs.unshift(`sent: ${JSON.stringify(payload)}`)
    render()
  }
})
  .use(defineBatchTrack({ defaultBatchDelay: 400, maxBatchKB: 64 }))
  .make()

// --- 2. Sandbox interactive DOM ---
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'secondary' | 'glass' = 'secondary') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })
const render = () => {
  out.textContent = logs.slice(0, 4).join('\n') || '(idle)'
}
render()
document.body.append(
  btn('Track batch', () => tracker.track({ event: 'page_view', path: '/docs' }), 'secondary'),
  btn('Track urgent', () => tracker.track({ event: 'checkout_start' }, 0), 'primary'),
  btn('Flush', () => void tracker.flush(), 'glass'),
  out
)
