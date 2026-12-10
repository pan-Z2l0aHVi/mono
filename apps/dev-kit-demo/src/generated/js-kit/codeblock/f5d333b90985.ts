import { getFileExtension } from '@greypan/js-kit'

// --- 1. 核心 API 用法 ---
function resolveExt(filename: string): string {
  return getFileExtension(filename)
}

// --- 2. 沙箱交互 DOM ---
const input = Object.assign(document.createElement('web-ui-input'), {
  value: 'archive.tar.gz',
  placeholder: '文件名',
  clearable: true
})
const output = document.createElement('pre')

function render() {
  try {
    output.textContent = `ext => "${resolveExt(input.value)}"`
  } catch (e) {
    output.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`
  }
}

input.addEventListener('input', render)
render()
document.body.append('filename: ', input, output)
