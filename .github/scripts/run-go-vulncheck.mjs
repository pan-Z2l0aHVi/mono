// cspell:ignore govulncheck purego stdlib uncalled vulncheck
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const IGNORED_SCAN_DIRS = new Set(['node_modules', 'dist', 'bin', '.git'])

const MODULE_OVERRIDES = {
  'apps/interweave': {
    args: ['-json', '-tags=purego', './...'],
    env: { CGO_ENABLED: '0' }
  }
}

/**
 * 动态发现仓库 `apps/` 下全部 Go 模块（排除 node_modules/dist/bin），
 * 保留 `apps/interweave` 的 `-tags=purego` + `CGO_ENABLED=0` 特例；发现 0 个模块时 fail-closed 抛错。
 *
 * @param {string} repoRoot
 */
export function discoverGoModules(repoRoot) {
  const appsDir = path.join(repoRoot, 'apps')
  if (!fs.existsSync(appsDir)) {
    throw new Error(`apps directory not found under ${repoRoot}`)
  }
  const found = []
  const walk = currentDir => {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (IGNORED_SCAN_DIRS.has(entry.name)) continue
        walk(path.join(currentDir, entry.name))
      } else if (entry.isFile() && entry.name === 'go.mod') {
        const relDir = path.relative(repoRoot, currentDir).split(path.sep).join('/')
        found.push(relDir)
      }
    }
  }
  walk(appsDir)
  found.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  if (found.length === 0) {
    throw new Error(`no Go modules (go.mod) found under ${appsDir}`)
  }
  return found.map(dir => {
    const override = MODULE_OVERRIDES[dir]
    return {
      name: dir,
      dir,
      args: override?.args ?? ['-json', './...'],
      env: override?.env ?? {}
    }
  })
}

export const GO_MODULES = discoverGoModules(path.resolve(import.meta.dirname, '../..'))

/**
 * 解析 `govulncheck -json` 输出的连续多行 JSON 对象流。
 * 遇到未闭合对象、非空白垃圾字符或非法 JSON 时严格抛错（fail-closed）。
 *
 * @param {string} raw
 * @returns {Array<Record<string, unknown>>}
 */
export function parseConcatenatedJsonObjects(raw) {
  const objects = []
  let depth = 0
  let start = -1
  let inString = false
  let escaped = false

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }

    if (depth === 0) {
      if (/\s/u.test(ch)) continue
      if (ch !== '{') {
        throw new Error(`unexpected character ${JSON.stringify(ch)} at offset ${i}`)
      }
      start = i
      depth = 1
      continue
    }

    if (ch === '"') {
      inString = true
    } else if (ch === '{') {
      depth += 1
    } else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        objects.push(JSON.parse(raw.slice(start, i + 1)))
        start = -1
      }
    }
  }

  if (inString || depth !== 0) {
    throw new Error('unexpected end of govulncheck JSON stream')
  }

  return objects
}

/**
 * 按模块归属（第三方 vs `stdlib`）与可达性（`called` vs `uncalled`）对 `govulncheck -json` 输出分级。
 * 若输出缺少合法 `config` 消息则严格抛错（fail-closed）。
 *
 * @param {string} raw
 */
export function classifyGovulncheckOutput(raw) {
  const objects = parseConcatenatedJsonObjects(raw)
  const hasConfig = objects.some(item => item && typeof item === 'object' && 'config' in item)
  if (!hasConfig) {
    throw new Error('govulncheck JSON output is missing required config record')
  }

  const osvById = new Map()
  for (const item of objects) {
    const osv = item.osv
    if (osv && typeof osv === 'object' && typeof osv.id === 'string') {
      osvById.set(osv.id, osv)
    }
  }

  const buckets = {
    thirdPartyCalled: new Map(),
    thirdPartyUncalled: new Map(),
    stdlibCalled: new Map(),
    stdlibUncalled: new Map()
  }

  for (const item of objects) {
    const finding = item.finding
    if (!finding || typeof finding !== 'object' || typeof finding.osv !== 'string') continue

    const trace = Array.isArray(finding.trace) ? finding.trace : []
    const modulePath = typeof trace[0]?.module === 'string' && trace[0].module ? trace[0].module : 'unknown'
    const isCalled = trace.some(frame => typeof frame?.function === 'string' && frame.function.length > 0)
    const isStdlib = modulePath === 'stdlib'

    const osv = osvById.get(finding.osv)
    const pkgPath = typeof trace[0]?.package === 'string' && trace[0].package ? trace[0].package : ''
    const entry = {
      id: finding.osv,
      module: modulePath,
      pkg: pkgPath,
      fixedVersion: typeof finding.fixed_version === 'string' ? finding.fixed_version : '',
      summary: typeof osv?.summary === 'string' ? osv.summary : ''
    }
    const key = `${entry.id}@${entry.module}`

    if (isStdlib) {
      if (isCalled) {
        buckets.stdlibCalled.set(key, entry)
        buckets.stdlibUncalled.delete(key)
      } else if (!buckets.stdlibCalled.has(key)) {
        buckets.stdlibUncalled.set(key, entry)
      }
    } else if (isCalled) {
      buckets.thirdPartyCalled.set(key, entry)
      buckets.thirdPartyUncalled.delete(key)
    } else if (!buckets.thirdPartyCalled.has(key)) {
      buckets.thirdPartyUncalled.set(key, entry)
    }
  }

  const sortEntries = map =>
    [...map.values()].sort((a, b) => a.id.localeCompare(b.id) || a.module.localeCompare(b.module))
  return {
    thirdPartyCalled: sortEntries(buckets.thirdPartyCalled),
    thirdPartyUncalled: sortEntries(buckets.thirdPartyUncalled),
    stdlibCalled: sortEntries(buckets.stdlibCalled),
    stdlibUncalled: sortEntries(buckets.stdlibUncalled)
  }
}

const MAX_ERROR_OUTPUT_BYTES = 4096

export function truncateOutput(text, maxBytes = MAX_ERROR_OUTPUT_BYTES) {
  const raw = typeof text === 'string' ? text.trim() : ''
  const totalBytes = Buffer.byteLength(raw, 'utf8')
  if (totalBytes <= maxBytes) return raw
  const tail = Buffer.from(raw, 'utf8')
    .subarray(totalBytes - maxBytes)
    .toString('utf8')
  return `... (truncated, showing last ${maxBytes} of ${totalBytes} bytes)\n${tail}`
}

/**
 * 校验单个模块的 govulncheck 子进程结果并分级：
 * - 允许退出码 0（无漏洞或 JSON 模式正常结束）与 3（govulncheck 发现漏洞约定退出码）；
 * - 进程错误、信号终止或其他非零退出码一律 fail-closed 抛错（错误信息截断避免淹没日志）。
 */
export function evaluateGovulncheckResult(proc, moduleName) {
  if (proc.error) {
    throw new Error(`${moduleName}: failed to execute govulncheck: ${proc.error.message}`)
  }
  if (proc.signal || (proc.status !== 0 && proc.status !== 3)) {
    const exitReason = proc.signal ? `status ${proc.status} (signal ${proc.signal})` : `status ${proc.status}`
    const detailSource = proc.stderr && proc.stderr.trim() ? proc.stderr : proc.stdout
    const detail = truncateOutput(detailSource)
    throw new Error(`${moduleName}: govulncheck exited with ${exitReason}${detail ? `\n${detail}` : ''}`)
  }

  const classified = classifyGovulncheckOutput(proc.stdout)
  return {
    name: moduleName,
    ...classified,
    isBlocking: classified.thirdPartyCalled.length > 0
  }
}

export function formatSummaryMarkdown(results) {
  const lines = [
    '## Go Vulnerability Audit (`govulncheck`)',
    '',
    '| Module | 3rd-party Called (Blocking) | 3rd-party Uncalled | stdlib Called (Warn) | stdlib Uncalled |',
    '| --- | ---: | ---: | ---: | ---: |'
  ]
  for (const item of results) {
    lines.push(
      `| \`${item.name}\` | ${item.thirdPartyCalled.length} | ${item.thirdPartyUncalled.length} | ${item.stdlibCalled.length} | ${item.stdlibUncalled.length} |`
    )
  }

  const blocking = results.flatMap(item =>
    item.thirdPartyCalled.map(
      entry =>
        `- \`${item.name}\`: **${entry.id}** (\`${entry.module}\`${entry.fixedVersion ? `, fixed in \`${entry.fixedVersion}\`` : ''})${entry.summary ? ` — ${entry.summary}` : ''}`
    )
  )
  if (blocking.length > 0) {
    lines.push('', '### Blocking Third-Party Called Vulnerabilities', ...blocking)
  }

  const stdlibWarnings = results.flatMap(item =>
    item.stdlibCalled.map(
      entry =>
        `- \`${item.name}\`: **${entry.id}** (\`${entry.pkg || entry.module}\`${entry.fixedVersion ? `, fixed in \`${entry.fixedVersion}\`` : ''})${entry.summary ? ` — ${entry.summary}` : ''}`
    )
  )
  if (stdlibWarnings.length > 0) {
    lines.push('', '### Warning: stdlib Called Vulnerabilities (Non-Blocking)', ...stdlibWarnings)
  }

  return `${lines.join('\n')}\n`
}

function runAll(repoRoot) {
  const modules = discoverGoModules(repoRoot)
  const results = []
  let hasBlocking = false

  for (const mod of modules) {
    const cwd = path.join(repoRoot, mod.dir)
    const proc = spawnSync('govulncheck', mod.args, {
      cwd,
      env: { ...process.env, ...mod.env },
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024
    })

    const evaluated = evaluateGovulncheckResult(proc, mod.name)
    results.push(evaluated)
    if (evaluated.isBlocking) {
      hasBlocking = true
    }
    const classified = evaluated

    console.log(
      `[go-vulncheck] ${mod.name}: 3rd-party called=${classified.thirdPartyCalled.length}, 3rd-party uncalled=${classified.thirdPartyUncalled.length}, stdlib called=${classified.stdlibCalled.length}, stdlib uncalled=${classified.stdlibUncalled.length}`
    )
    for (const entry of classified.thirdPartyCalled) {
      console.error(
        `  BLOCK ${entry.id} (${entry.module}${entry.fixedVersion ? ` -> ${entry.fixedVersion}` : ''}): ${entry.summary}`
      )
    }
    for (const entry of classified.stdlibCalled) {
      console.warn(
        `  WARN  ${entry.id} (${entry.pkg || entry.module}${entry.fixedVersion ? ` -> ${entry.fixedVersion}` : ''}): ${entry.summary}`
      )
    }
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (summaryPath) {
    fs.appendFileSync(summaryPath, formatSummaryMarkdown(results))
  }

  if (hasBlocking) {
    process.exit(1)
  }
}

function isMain() {
  if (!process.argv[1]) return false
  try {
    return (
      pathToFileURL(fs.realpathSync(path.resolve(process.argv[1]))).href ===
      pathToFileURL(fs.realpathSync(fileURLToPath(import.meta.url))).href
    )
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  }
}

if (isMain()) {
  const repoRoot = path.resolve(import.meta.dirname, '../..')
  try {
    runAll(repoRoot)
  } catch (error) {
    console.error(`[go-vulncheck] ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
