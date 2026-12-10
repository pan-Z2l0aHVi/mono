import { andThen, err, isOk, ok, unwrap, type Result } from '@greypan/js-kit/rust'

// --- 1. 核心 API 用法 ---
function parsePositive(raw: string): Result<number, string> {
  const num = Number(raw)
  return Number.isFinite(num) && num > 0 ? ok(num) : err('Expected a positive number')
}

// --- 2. 沙箱交互 DOM ---
const input = Object.assign(document.createElement('web-ui-input'), { value: '42' })
const output = document.createElement('pre')

async function render() {
  const doubled = await andThen(parsePositive(input.value), n => ok(n * 2))
  output.textContent = isOk(doubled) ? `Ok(${unwrap(doubled)})` : `Err(${doubled.error})`
}

input.addEventListener('input', () => void render())
void render()
document.body.append('value: ', input, output)
