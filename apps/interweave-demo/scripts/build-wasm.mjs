// cspell:words GOEXPERIMENT GOFLAGS GOWASM GOWORK
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptPath = fileURLToPath(import.meta.url)
const demoDir = path.resolve(path.dirname(scriptPath), '..')
const interweaveDir = path.resolve(demoDir, '../interweave')
const maplayoutDir = path.join(interweaveDir, 'backend/library/core/maplayout')
const outDir = path.join(demoDir, 'src/generated')
const wasmOut = path.join(outDir, 'maplayout.wasm')
const wasmExecOut = path.join(outDir, 'wasm_exec.js')
const wasmExecDtsOut = path.join(outDir, 'wasm_exec.d.ts')
const stampOut = path.join(outDir, '.maplayout.stamp')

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

function collectGoSourceFiles(dir, baseDir) {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectGoSourceFiles(abs, baseDir))
      continue
    }
    if (!entry.isFile() || !entry.name.endsWith('.go') || entry.name.endsWith('_test.go')) continue
    files.push({
      abs,
      rel: path.relative(baseDir, abs).replaceAll('\\', '/')
    })
  }
  return files
}

function compareCodeUnit(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function computeFingerprint(goEnv) {
  const hash = createHash('sha256')
  const feed = (label, data) => {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8')
    hash.update(label, 'utf8')
    hash.update('\0')
    hash.update(String(buf.length), 'utf8')
    hash.update('\0')
    hash.update(buf)
    hash.update('\0')
  }

  feed('go-env', JSON.stringify(goEnv))
  feed('script', readFileSync(scriptPath))
  feed('go.mod', readFileSync(path.join(interweaveDir, 'go.mod')))
  feed('go.sum', readFileSync(path.join(interweaveDir, 'go.sum')))

  const goFiles = collectGoSourceFiles(maplayoutDir, maplayoutDir).sort((a, b) => compareCodeUnit(a.rel, b.rel))
  for (const file of goFiles) {
    feed(file.rel, readFileSync(file.abs))
  }

  return hash.digest('hex')
}

function readStamp() {
  if (!existsSync(stampOut)) return null
  try {
    return JSON.parse(readFileSync(stampOut, 'utf8'))
  } catch {
    return null
  }
}

function outputsMatchStamp(stamp) {
  if (!stamp || typeof stamp.hash !== 'string' || !stamp.files || typeof stamp.files !== 'object') return false
  for (const [name, target] of [
    ['maplayout.wasm', wasmOut],
    ['wasm_exec.js', wasmExecOut],
    ['wasm_exec.d.ts', wasmExecDtsOut]
  ]) {
    if (!existsSync(target)) return false
    const expectedSize = stamp.files[name]
    if (typeof expectedSize !== 'number' || statSync(target).size !== expectedSize) return false
  }
  return true
}

const rawGoEnv = runGo(
  ['env', '-json', 'GOROOT', 'GOFLAGS', 'GOWORK', 'GOTOOLCHAIN', 'GOWASM', 'GOEXPERIMENT', 'GOVERSION'],
  {
    env: { ...process.env, GOOS: 'js', GOARCH: 'wasm', CGO_ENABLED: '0' }
  }
)
const goEnv = JSON.parse(rawGoEnv)
const normalizedGoEnv = {
  GOROOT: goEnv.GOROOT ?? '',
  GOFLAGS: goEnv.GOFLAGS ?? '',
  GOWORK: goEnv.GOWORK ?? '',
  GOTOOLCHAIN: goEnv.GOTOOLCHAIN ?? '',
  GOWASM: goEnv.GOWASM ?? '',
  GOEXPERIMENT: goEnv.GOEXPERIMENT ?? '',
  GOVERSION: goEnv.GOVERSION ?? ''
}

mkdirSync(outDir, { recursive: true })

const fingerprint = computeFingerprint(normalizedGoEnv)
const currentStamp = readStamp()
if (currentStamp && currentStamp.hash === fingerprint && outputsMatchStamp(currentStamp)) {
  const sizeMb = (statSync(wasmOut).size / 1024 / 1024).toFixed(2)
  console.log(`build-wasm: 输入未变更，跳过重新编译 src/generated/maplayout.wasm (${sizeMb} MB)`)
  process.exit(0)
}

const tmpWasmOut = `${wasmOut}.${process.pid}.tmp`
try {
  runGo(
    ['build', '-trimpath', '-buildvcs=false', '-o', tmpWasmOut, './backend/library/core/maplayout/cmd/maplayout-wasm'],
    {
      env: { ...process.env, GOOS: 'js', GOARCH: 'wasm', CGO_ENABLED: '0' }
    }
  )
  if (!existsSync(wasmOut) || !readFileSync(wasmOut).equals(readFileSync(tmpWasmOut))) {
    renameSync(tmpWasmOut, wasmOut)
  }
} finally {
  rmSync(tmpWasmOut, { force: true })
}

const goRoot = normalizedGoEnv.GOROOT.trim()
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

// 严格在 3 个产物全部原子落盘后再写 stamp。
const nextStamp = {
  hash: fingerprint,
  files: {
    'maplayout.wasm': statSync(wasmOut).size,
    'wasm_exec.js': statSync(wasmExecOut).size,
    'wasm_exec.d.ts': statSync(wasmExecDtsOut).size
  }
}
writeIfChanged(stampOut, `${JSON.stringify(nextStamp, null, 2)}\n`)

const sizeMb = (statSync(wasmOut).size / 1024 / 1024).toFixed(2)
console.log(`build-wasm: 已生成 src/generated/maplayout.wasm (${sizeMb} MB)`)
