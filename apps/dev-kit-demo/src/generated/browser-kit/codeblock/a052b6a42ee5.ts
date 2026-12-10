import { off, on } from '@greypan/browser-kit'

// --- 1. Core API usage ---
const logs: string[] = []
const handleKeydown = (event: KeyboardEvent) => {
  logs.unshift(`key=${event.key} code=${event.code}`)
  out.textContent = logs.slice(0, 5).join('\n')
}
on(window, 'keydown', handleKeydown)

// --- 2. Sandbox interactive DOM ---
const pad = Object.assign(document.createElement('div'), {
  tabIndex: 0,
  textContent: 'Click here to focus and press any key',
  className:
    'mb-2 rounded-lg border border-dashed border-(--wui-color-border) px-3 py-2 text-xs text-(--wui-color-text-secondary)'
})
const btn = Object.assign(document.createElement('web-ui-button'), { textContent: 'Detach listener' })
const out = document.createElement('pre')
btn.addEventListener('click', () => {
  off(window, 'keydown', handleKeydown)
  out.textContent = 'Detached window keydown listener'
})
document.body.append(pad, btn, out)
