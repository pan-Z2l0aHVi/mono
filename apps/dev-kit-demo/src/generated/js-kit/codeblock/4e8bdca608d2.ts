import { defineBatchEmitter } from '@greypan/js-kit'

// --- 1. Core API usage ---
const batches: string[][] = []
const emitter = defineBatchEmitter<string>({
  onFlushed: items => {
    batches.unshift(items)
    render()
  }
}).make()

// --- 2. Sandbox interactive DOM ---
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'secondary' = 'secondary') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })
const render = () => {
  out.textContent = batches.map((b, i) => `#${batches.length - i}: ${JSON.stringify(b)}`).join('\n') || '(empty)'
}
render()
document.body.append(
  btn('Emit click', () => void emitter.batchEmit('click', 300), 'secondary'),
  btn('Emit scroll', () => void emitter.batchEmit('scroll', 300), 'secondary'),
  btn('Flush', () => emitter.flush(), 'primary'),
  out
)
