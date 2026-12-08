import { defineLocal } from '@greypan/browser-kit'

// --- 1. 核心 API 用法 ---
const store = defineLocal('demo:storage-ttl')

function saveEntry(key: string, val: string, ttlMs: number) {
  store.set(key, val, ttlMs > 0 ? ttlMs : undefined)
  return store.get<string>(key)
}

// --- 2. 沙箱交互 DOM ---
const keyInput = Object.assign(document.createElement('input'), { value: 'otp' })
const valInput = Object.assign(document.createElement('input'), { value: '482910' })
const out = document.createElement('pre')
const btn = (label: string, fn: () => void) =>
  Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick: fn })

const refresh = () => {
  out.textContent = `has=${store.has(keyInput.value)} value=${JSON.stringify(store.get<string>(keyInput.value))}`
}
refresh()
document.body.append(
  keyInput,
  ' ',
  valInput,
  ' ',
  btn('写入(5s TTL)', () => {
    saveEntry(keyInput.value, valInput.value, 5000)
    refresh()
  }),
  btn('读取', refresh),
  btn('删除', () => {
    store.remove(keyInput.value)
    refresh()
  }),
  out
)
