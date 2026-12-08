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
const btn = (label: string, fn: () => void) =>
  Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick: fn })
const render = () => {
  out.textContent = logs.slice(0, 5).join('\n') || '(pending)'
}
render()
document.body.append(
  btn('Pause', () => queue.pause()),
  btn('Enqueue', () => void queue.enqueue(`job-${++seq}`)),
  btn('Resume', () => void queue.resume()),
  out
)
