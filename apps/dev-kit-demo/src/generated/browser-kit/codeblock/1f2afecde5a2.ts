import { copyToClipboard } from '@greypan/browser-kit'

// --- 1. 核心 API 用法 ---
async function copyText(text: string) {
  await copyToClipboard(text)
}

// --- 2. 沙箱交互 DOM ---
const input = Object.assign(document.createElement('web-ui-input'), {
  value: 'Hello from @greypan/browser-kit',
  placeholder: '待复制文本',
  clearable: true
})
input.style.setProperty('--wui-input-width', 'min(100%, 300px)')
const btn = Object.assign(document.createElement('web-ui-button'), {
  textContent: '复制文本',
  variant: 'primary' as const
})
const status = document.createElement('pre')

btn.addEventListener('click', async () => {
  try {
    await copyText(input.value)
    status.textContent = `已复制: "${input.value}"`
  } catch (e) {
    status.textContent = `复制失败: ${e instanceof Error ? e.message : String(e)}`
  }
})
document.body.append('文本: ', input, ' ', btn, status)
