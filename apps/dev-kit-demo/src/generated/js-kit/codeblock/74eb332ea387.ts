import { defineBatchEmitter } from '@greypan/js-kit'

// --- 1. 核心 API 用法 ---
const batches: string[][] = []
const emitter = defineBatchEmitter<string>({
  onFlushed: items => {
    batches.unshift(items)
    render()
  }
}).make()

// --- 2. 沙箱交互 DOM ---
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'secondary' = 'secondary') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })
const render = () => {
  out.textContent = batches.map((b, i) => `#${batches.length - i}: ${JSON.stringify(b)}`).join('\n') || '(空)'
}
render()
document.body.append(
  btn('Emit click', () => void emitter.batchEmit('click', 300), 'secondary'),
  btn('Emit scroll', () => void emitter.batchEmit('scroll', 300), 'secondary'),
  btn('Flush', () => emitter.flush(), 'primary'),
  out
)
