import fs from 'node:fs'
import path from 'node:path'

import type { Plugin, ResolvedConfig, Rollup } from 'vite'

import { DEFAULT_SANDBOX_HTML_FILE, hasSandboxFlag, resolveSandboxId } from './index'

const SANDBOX_MANIFEST_ID = 'virtual:codeblock-sandbox/manifest'
const RESOLVED_MANIFEST_ID = `\0${SANDBOX_MANIFEST_ID}`
const SANDBOX_ENTRY_ID = 'virtual:codeblock-sandbox/entry'
const RESOLVED_ENTRY_ID = `\0${SANDBOX_ENTRY_ID}`

export interface CodeblockSandboxPluginOptions {
  /** 生成物根目录（相对 Vite root），默认 `src/generated`。 */
  readonly generatedDir?: string
  /** 沙箱 HTML 文件名，默认 `__codeblock-sandbox.html`。 */
  readonly sandboxHtmlFile?: string
}

export interface SandboxEntryRecord {
  readonly id: string
  readonly importPath: string
}

/**
 * 从 `*.meta.js` 文本中静态提取带 `sandbox` 标记的非衍生 `codeblock` 节点，
 * 避免通过 Node `import()` 执行生成物导致 ESM 缓存陈旧或长时 dev 内存泄漏。
 */
export function extractSandboxEntriesFromMetaSource(
  metaSource: string,
  namespace: string,
  metaDirRelativeToRoot: string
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
    if (!hasSandboxFlag(metaValue)) continue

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

function collectSandboxManifest(root: string, generatedDir: string): SandboxEntryRecord[] {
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

      for (const record of extractSandboxEntriesFromMetaSource(source, namespace, relDirToRoot)) {
        if (!byId.has(record.id)) byId.set(record.id, record)
      }
    }
  }

  walk(baseDir)
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
}

function renderManifestModule(entries: readonly SandboxEntryRecord[], serveBase?: string): string {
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

function renderSandboxHtml(bodyScript: string, cssHrefs: readonly string[] = []): string {
  const links = cssHrefs.map(href => `    <link rel="stylesheet" href="${href}" />`).join('\n')
  const headLinks = links ? `${links}\n` : ''
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Codeblock Sandbox</title>
${headLinks}  </head>
  <body>
${bodyScript}
  </body>
</html>
`
}

const ENTRY_BOOTSTRAP_LINES = [
  `import { mountSandboxClient } from '@greypan/codeblock-sandbox/client'`,
  `import manifest from '${SANDBOX_MANIFEST_ID}'`,
  `void mountSandboxClient(manifest)`
].join('\n')

function collectImportedCss(chunk: Rollup.OutputChunk, bundle: Rollup.OutputBundle): string[] {
  const css = new Set<string>()
  const visited = new Set<string>()

  const visit = (current: Rollup.OutputChunk): void => {
    if (visited.has(current.fileName)) return
    visited.add(current.fileName)

    const meta = (current as Rollup.OutputChunk & { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata
    if (meta?.importedCss) {
      for (const file of meta.importedCss) css.add(file)
    }

    for (const dep of current.imports) {
      const next = bundle[dep]
      if (next && next.type === 'chunk') visit(next)
    }
  }

  visit(chunk)
  return [...css]
}

/**
 * Vite 代码块沙箱插件：
 * - 工厂函数零副作用，仅在 `buildStart` (`order: 'post', sequential: true`) 与请求阶段按需工作；
 * - 严格区分 `config.command === 'build'` 与 dev 中间件，支持任意 `base` 与按需分包。
 */
export function codeblockSandboxPlugin(options: CodeblockSandboxPluginOptions = {}): Plugin {
  const generatedDir = options.generatedDir ?? 'src/generated'
  const sandboxHtmlFile = options.sandboxHtmlFile ?? DEFAULT_SANDBOX_HTML_FILE

  let config: ResolvedConfig | undefined
  let chunkRef: string | undefined

  return {
    name: 'codeblock-sandbox',

    configResolved(resolved) {
      config = resolved
    },

    resolveId(id) {
      if (id === SANDBOX_MANIFEST_ID) return RESOLVED_MANIFEST_ID
      if (id === SANDBOX_ENTRY_ID) return RESOLVED_ENTRY_ID
      return null
    },

    load(id) {
      if (id === RESOLVED_ENTRY_ID) {
        return `${ENTRY_BOOTSTRAP_LINES}\n`
      }
      if (id === RESOLVED_MANIFEST_ID) {
        if (!config) return 'export default {}\n'
        return renderManifestModule(
          collectSandboxManifest(config.root, generatedDir),
          config.command === 'serve' ? config.base : undefined
        )
      }
      return null
    },

    buildStart: {
      order: 'post',
      sequential: true,
      handler() {
        if (config?.command !== 'build') return
        chunkRef = this.emitFile({
          type: 'chunk',
          id: SANDBOX_ENTRY_ID,
          name: 'codeblock-sandbox'
        })
      }
    },

    generateBundle(_, bundle) {
      if (config?.command !== 'build' || !chunkRef) return
      const fileName = this.getFileName(chunkRef)
      const entryChunk = bundle[fileName]
      const cssFiles = entryChunk && entryChunk.type === 'chunk' ? collectImportedCss(entryChunk, bundle) : []
      const html = renderSandboxHtml(
        `    <script type="module" src="./${fileName}"></script>`,
        cssFiles.map(file => `./${file}`)
      )
      this.emitFile({
        type: 'asset',
        fileName: sandboxHtmlFile,
        source: html
      })
    },

    configureServer(server) {
      const base = config?.base ?? '/'
      const normalizedBase = base.endsWith('/') ? base : `${base}/`
      const targetPath = `${normalizedBase}${sandboxHtmlFile}`
      const absGeneratedDir = path.resolve(server.config.root, generatedDir)

      const invalidateManifest = (file: string): void => {
        if (!file.startsWith(absGeneratedDir) || !file.endsWith('.meta.js')) return
        const mod = server.moduleGraph.getModuleById(RESOLVED_MANIFEST_ID)
        if (mod) server.moduleGraph.invalidateModule(mod)
      }

      for (const event of ['add', 'change', 'unlink'] as const) {
        server.watcher.on(event, invalidateManifest)
      }

      server.middlewares.use((req, res, next) => {
        if (!req.url) return next()
        const pathname = new URL(req.url, 'http://localhost').pathname
        if (pathname !== targetPath) return next()
        const reqUrl = req.url
        void (async () => {
          try {
            const rawHtml = renderSandboxHtml(`    <script type="module">\n${ENTRY_BOOTSTRAP_LINES}\n    </script>`)
            const html = await server.transformIndexHtml(reqUrl, rawHtml)
            res.statusCode = 200
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(html)
          } catch (error) {
            next(error)
          }
        })()
      })
    }
  }
}
