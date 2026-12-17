import { defineLocal } from '@greypan/browser-kit'

// --- 1. Core API usage ---
const store = defineLocal('demo:storage-ttl')

function saveEntry(key: string, val: string, ttlMs: number) {
  store.set(key, val, ttlMs > 0 ? ttlMs : undefined)
  return store.get<string>(key)
}

// --- 2. Sandbox interactive DOM ---
const keyInput = Object.assign(document.createElement('web-ui-input'), {
  value: 'otp',
  placeholder: 'Key',
  clearable: true
})
const valInput = Object.assign(document.createElement('web-ui-input'), {
  value: '482910',
  placeholder: 'Value',
  clearable: true
})
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'secondary' | 'danger' = 'secondary') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })

const refresh = () => {
  out.textContent = `has=${store.has(keyInput.value)} value=${JSON.stringify(store.get<string>(keyInput.value))}`
}
refresh()
document.body.append(
  'key: ',
  keyInput,
  ' value: ',
  valInput,
  ' ',
  btn(
    'Save (5s TTL)',
    () => {
      saveEntry(keyInput.value, valInput.value, 5000)
      refresh()
    },
    'primary'
  ),
  btn('Read', refresh, 'secondary'),
  btn(
    'Remove',
    () => {
      store.remove(keyInput.value)
      refresh()
    },
    'danger'
  ),
  out
)
