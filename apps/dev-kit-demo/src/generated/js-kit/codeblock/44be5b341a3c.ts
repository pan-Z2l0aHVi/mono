import { parseUrl, stringifyUrl } from '@greypan/js-kit'

// --- 1. 核心 API 用法 ---
function inspectUrl(raw: string) {
  const parsed = parseUrl(raw)
  const rebuilt = stringifyUrl({ base: parsed.base, query: { ...parsed.query, page: '2' }, hash: parsed.hash }, true)
  return { parsed, rebuilt }
}

// --- 2. 沙箱交互 DOM ---
const input = Object.assign(document.createElement('input'), {
  value: 'https://example.com/search?q=mono&tag=a&tag=b#top',
  style: 'width:100%;box-sizing:border-box'
})
const output = document.createElement('pre')

function render() {
  try {
    output.textContent = JSON.stringify(inspectUrl(input.value), null, 2)
  } catch (e) {
    output.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`
  }
}

input.addEventListener('input', render)
render()
document.body.append(input, output)
