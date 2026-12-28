import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const demoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const interweaveDir = path.resolve(demoDir, '../interweave')
const outDir = path.resolve(demoDir, 'src/generated')
const wasmOut = path.join(outDir, 'maplayout.wasm')
const wasmExecOut = path.join(outDir, 'wasm_exec.js')
const wasmExecDtsOut = path.join(outDir, 'wasm_exec.d.ts')

function runGo(args, options = {}) {
  const result = spawnSync('go', args, { cwd: interweaveDir, encoding: 'utf8', ...options })
  if (result.error) {
    throw new Error(`build-wasm: 无法执行 go（请确认已通过 mise 安装 Go 且在 PATH 中）：${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new Error(
      `build-wasm: go ${args.join(' ')} 失败（exit ${result.status}）\n${result.stderr ?? ''}${result.stdout ?? ''}`
    )
  }
  return result.stdout
}

function writeIfChanged(target, content) {
  const next = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
  if (existsSync(target) && readFileSync(target).equals(next)) return false
  const tmp = `${target}.${process.pid}.tmp`
  writeFileSync(tmp, next)
  renameSync(tmp, target)
  return true
}

mkdirSync(outDir, { recursive: true })

const tmpWasmOut = `${wasmOut}.${process.pid}.tmp`
try {
  runGo(
    ['build', '-trimpath', '-buildvcs=false', '-o', tmpWasmOut, './backend/library/core/maplayout/cmd/maplayout-wasm'],
    {
      env: { ...process.env, GOOS: 'js', GOARCH: 'wasm', CGO_ENABLED: '0' }
    }
  )
  writeIfChanged(wasmOut, readFileSync(tmpWasmOut))
} finally {
  rmSync(tmpWasmOut, { force: true })
}

const goRoot = runGo(['env', 'GOROOT']).trim()
const wasmExecCandidates = [path.join(goRoot, 'lib/wasm/wasm_exec.js'), path.join(goRoot, 'misc/wasm/wasm_exec.js')]
const wasmExecPath = wasmExecCandidates.find(candidate => existsSync(candidate))
if (!wasmExecPath) {
  throw new Error(`build-wasm: 找不到 Go 的 wasm_exec.js（已查找：${wasmExecCandidates.join(', ')}）`)
}

// Go 自带 wasm_exec.js 是 IIFE 脚本；追加默认导出即可作为 ESM 直接 import，
// 避免 CSP 敏感的 eval / 动态 <script> 注入，浏览器与 Node 测试共用同一加载路径。
const wasmExecSource = readFileSync(wasmExecPath, 'utf8')
writeIfChanged(wasmExecOut, `${wasmExecSource}\nexport default globalThis.Go\n`)
writeIfChanged(
  wasmExecDtsOut,
  [
    'declare const Go: {',
    '  new (): {',
    '    importObject: WebAssembly.Imports',
    '    run(instance: WebAssembly.Instance): Promise<void>',
    '  }',
    '}',
    'export default Go',
    ''
  ].join('\n')
)

const sizeMb = (statSync(wasmOut).size / 1024 / 1024).toFixed(2)
console.log(`build-wasm: 已生成 src/generated/maplayout.wasm (${sizeMb} MB)`)
