import { off, on } from '@greypan/browser-kit'

// --- 1. 核心 API 用法 ---
const logs: string[] = []
const handleKeydown = (event: KeyboardEvent) => {
  logs.unshift(`key=${event.key} code=${event.code}`)
  out.textContent = logs.slice(0, 5).join('\n')
}
on(window, 'keydown', handleKeydown)

// --- 2. 沙箱交互 DOM ---
const pad = Object.assign(document.createElement('div'), {
  tabIndex: 0,
  textContent: '点击此处聚焦后按任意键（支持解绑测试）',
  className:
    'mb-2 rounded-lg border border-dashed border-(--wui-color-border) px-3 py-2 text-xs text-(--wui-color-text-secondary)'
})
const btn = Object.assign(document.createElement('web-ui-button'), { textContent: '解绑监听' })
const out = document.createElement('pre')
btn.addEventListener('click', () => {
  off(window, 'keydown', handleKeydown)
  out.textContent = '已解绑 window keydown 监听'
})
document.body.append(pad, btn, out)
