import { defineAckQueue } from '@greypan/js-kit'

// --- 1. Core API usage ---
const logs: string[] = []
let seq = 0
const queue = defineAckQueue<string>({
  onConsume: async item => {
    logs.unshift(`consumed: ${item}`)
    render()
  }
}).make()

// --- 2. Sandbox interactive DOM ---
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'glass' | 'danger' = 'glass') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })
const render = () => {
  out.textContent = logs.slice(0, 5).join('\n') || '(pending)'
}
render()
document.body.append(
  btn('Pause', () => queue.pause(), 'danger'),
  btn('Enqueue', () => void queue.enqueue(`job-${++seq}`), 'primary'),
  btn('Resume', () => void queue.resume(), 'glass'),
  out
)
