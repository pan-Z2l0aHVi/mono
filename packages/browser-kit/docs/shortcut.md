# Event Shortcut

`on` and `off` are thin, strongly-typed wrappers around `addEventListener` and `removeEventListener` for `Window` and `Document`, inferring the exact event type from `WindowEventMap` and `DocumentEventMap`.

## Typed global event listeners

Attach listeners with full event type inference and clean them up with `off` (or an `AbortSignal`).

```ts sandbox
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
  style: 'padding:8px;border:1px dashed currentColor;margin-bottom:6px'
})
const btn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Detach listener' })
const out = document.createElement('pre')
btn.addEventListener('click', () => {
  off(window, 'keydown', handleKeydown)
  out.textContent = 'Detached window keydown listener'
})
document.body.append(pad, btn, out)
```

## API

| Function | Signature                                                        | Description                         |
| -------- | ---------------------------------------------------------------- | ----------------------------------- |
| `on`     | `(target: Window \| Document, type, listener, options?) => void` | Typed `addEventListener` wrapper    |
| `off`    | `(target: Window \| Document, type, listener, options?) => void` | Typed `removeEventListener` wrapper |
