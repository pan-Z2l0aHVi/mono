import fs from 'node:fs'
import path from 'node:path'

import { DEFAULT_SANDBOX_FLAG, hasSandboxFlag, resolveSandboxId } from '../core'

export interface SandboxEntryRecord {
  readonly id: string
  readonly importPath: string
}

export interface SandboxEntriesContext {
  readonly root: string
  readonly command: 'build' | 'serve'
}

export function isPathInsideDir(parentDir: string, targetFile: string): boolean {
  const rel = path.relative(parentDir, targetFile)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * 从 `*.meta.js` 文本中静态提取带指定标记（默认 `sandbox`）的非衍生 `codeblock` 节点，
 * 避免通过 Node `import()` 执行生成物导致 ESM 缓存陈旧或长时 dev 内存泄漏。
 */
export function extractSandboxEntriesFromMetaSource(
  metaSource: string,
  namespace: string,
  metaDirRelativeToRoot: string,
  flag: string = DEFAULT_SANDBOX_FLAG
): SandboxEntryRecord[] {
  const entries: SandboxEntryRecord[] = []
  for (const line of metaSource.split('\n')) {
    if (!line.includes("label: 'codeblock'")) continue
    if (line.includes('derived: true')) continue

    const metaMatch = /meta:\s*("(?:\\.|[^"\\])*")/.exec(line)
    if (!metaMatch) continue
    let metaValue: string
    try {
      metaValue = JSON.parse(metaMatch[1]!) as string
    } catch {
      continue
    }
    if (!hasSandboxFlag(metaValue, flag)) continue

    const pathMatch = /path:\s*'([^']+)'/.exec(line)
    if (!pathMatch) continue
    const nodePath = pathMatch[1]!
    const id = resolveSandboxId(namespace, nodePath)
    if (!id) continue

    const cleanNodePath = nodePath.replace(/^\.\//, '')
    const prefix = metaDirRelativeToRoot ? `${metaDirRelativeToRoot}/` : ''
    entries.push({
      id,
      importPath: `/${prefix}${cleanNodePath}`
    })
  }
  return entries
}

export function collectSandboxManifest(root: string, generatedDir: string, flag: string): SandboxEntryRecord[] {
  const baseDir = path.resolve(root, generatedDir)
  if (!fs.existsSync(baseDir)) return []

  const byId = new Map<string, SandboxEntryRecord>()

  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'codeblock') continue
        walk(fullPath)
        continue
      }
      if (!entry.name.endsWith('.meta.js')) continue

      const relToGenerated = path.relative(baseDir, path.dirname(fullPath)).split(path.sep).join('/')
      const namespace = relToGenerated === '.' ? '' : relToGenerated
      const relDirToRoot = path.relative(root, path.dirname(fullPath)).split(path.sep).join('/')
      const source = fs.readFileSync(fullPath, 'utf8')

      for (const record of extractSandboxEntriesFromMetaSource(source, namespace, relDirToRoot, flag)) {
        if (!byId.has(record.id)) byId.set(record.id, record)
      }
    }
  }

  walk(baseDir)
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
}

export function normalizeEntries(entries: readonly SandboxEntryRecord[]): SandboxEntryRecord[] {
  const byId = new Map<string, SandboxEntryRecord>()
  for (const entry of entries) {
    if (!byId.has(entry.id)) {
      const importPath = entry.importPath.startsWith('/') ? entry.importPath : `/${entry.importPath}`
      byId.set(entry.id, { id: entry.id, importPath })
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
}

export function renderManifestModule(entries: readonly SandboxEntryRecord[], serveBase?: string): string {
  if (serveBase !== undefined) {
    // dev / Vitest 模式下绕开 Vitest mocker 对动态 import() 的 AST 重写（子 iframe 无 __vitest_mocker__），
    // 并拼接 config.base 直接由浏览器向 Vite dev server 请求模块。
    const prefix = serveBase.endsWith('/') ? serveBase.slice(0, -1) : serveBase
    const lines = entries.map(
      entry => `  ${JSON.stringify(entry.id)}: () => dyn(${JSON.stringify(`${prefix}${entry.importPath}`)})`
    )
    return `const dyn = p => new Function('u', 'return import(u)')(p)\nexport default {\n${lines.join(',\n')}\n}\n`
  }
  const lines = entries.map(entry => `  ${JSON.stringify(entry.id)}: () => import(${JSON.stringify(entry.importPath)})`)
  return `export default {\n${lines.join(',\n')}\n}\n`
}
