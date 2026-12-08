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
  style: 'padding:8px;border:1px dashed currentColor;margin-bottom:6px'
})
const btn = Object.assign(document.createElement('button'), { type: 'button', textContent: '解绑监听' })
const out = document.createElement('pre')
btn.addEventListener('click', () => {
  off(window, 'keydown', handleKeydown)
  out.textContent = '已解绑 window keydown 监听'
})
document.body.append(pad, btn, out)
