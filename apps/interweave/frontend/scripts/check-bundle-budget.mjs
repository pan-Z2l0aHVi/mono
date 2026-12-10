import { readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ASSETS_DIR = fileURLToPath(new URL('../dist/assets', import.meta.url))
const MAX_TOTAL_BYTES = 5 * 1024 * 1024 // 5.0 MB
const MAX_JS_CHUNKS = 65
const FORBIDDEN_PATTERNS = [/\.wasm$/i, /^wasm-.*\.js$/i, /^emacs-lisp-.*\.js$/i, /^wolfram-.*\.js$/i]
const REQUIRED_I18N_PATTERNS = [/^main\.0\.zh-CN\.compiled-.*\.js$/, /^main\.0\.en\.compiled-.*\.js$/]

let entries
try {
  entries = readdirSync(ASSETS_DIR)
} catch {
  console.error(`[check:bundle] 未找到构建产物目录：${ASSETS_DIR}，请先运行 build:bundle`)
  process.exit(1)
}

let totalBytes = 0
const jsFiles = []
for (const name of entries) {
  const fullPath = path.join(ASSETS_DIR, name)
  const stat = statSync(fullPath)
  if (!stat.isFile()) continue
  totalBytes += stat.size
  if (name.endsWith('.js')) jsFiles.push(name)
}

const errors = []
if (totalBytes > MAX_TOTAL_BYTES) {
  errors.push(
    `dist/assets 总大小 ${(totalBytes / 1024 / 1024).toFixed(2)} MB 超过预算 ${(MAX_TOTAL_BYTES / 1024 / 1024).toFixed(2)} MB`
  )
}
if (jsFiles.length > MAX_JS_CHUNKS) {
  errors.push(`JS chunk 数量 ${jsFiles.length} 超过预算（<= ${MAX_JS_CHUNKS}）`)
}

for (const pattern of FORBIDDEN_PATTERNS) {
  const matched = entries.filter(name => pattern.test(name))
  if (matched.length > 0) {
    errors.push(`发现不应打包的残留产物 (${pattern}): ${matched.join(', ')}`)
  }
}

for (const pattern of REQUIRED_I18N_PATTERNS) {
  if (!jsFiles.some(name => pattern.test(name))) {
    errors.push(`缺少预期的 i18n 编译产物 (${pattern})`)
  }
}

const totalMb = (totalBytes / 1024 / 1024).toFixed(2)
if (errors.length > 0) {
  console.error(`[check:bundle] 校验失败（total=${totalMb} MB, jsChunks=${jsFiles.length}）：`)
  for (const err of errors) console.error(`  - ${err}`)
  process.exit(1)
}

console.log(`[check:bundle] PASS: total=${totalMb} MB (< 5.00 MB), jsChunks=${jsFiles.length} (<= ${MAX_JS_CHUNKS})`)
