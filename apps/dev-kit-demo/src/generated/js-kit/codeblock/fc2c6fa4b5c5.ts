import { definePlugin } from '@greypan/js-kit'

// --- 1. Core API usage ---
const defineLogger = () => definePlugin(() => ({ log: (msg: string) => `[log] ${msg}` }))
const defineAuth = () =>
  definePlugin((ctx: { log: (msg: string) => string }) => ({
    authLog: (msg: string) => `${ctx.log(msg)} (token: demo)`
  }))
const app = defineLogger().use(defineAuth()).make()

// --- 2. Sandbox interactive DOM ---
const input = Object.assign(document.createElement('web-ui-input'), { value: 'request sent' })
const out = document.createElement('pre')
const render = () => {
  out.textContent = app.authLog(input.value)
}
input.addEventListener('input', render)
render()
document.body.append('message: ', input, out)
