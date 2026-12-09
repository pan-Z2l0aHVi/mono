import path from 'node:path'

import type { Plugin, ResolvedConfig } from 'vite'

import { DEFAULT_SANDBOX_FLAG, normalizeSandboxHtmlFile } from '../core'

import { collectImportedCss, escapeHtml, relativeAssetHref, renderSandboxHtml } from './html'
import {
  collectSandboxManifest,
  isPathInsideDir,
  normalizeEntries,
  renderManifestModule,
  type SandboxEntriesContext,
  type SandboxEntryRecord
} from './sources'

export const SANDBOX_MANIFEST_ID = 'virtual:codeblock-sandbox/manifest'
const RESOLVED_MANIFEST_ID = `\0${SANDBOX_MANIFEST_ID}`
const SANDBOX_ENTRY_ID = 'virtual:codeblock-sandbox/entry'
const RESOLVED_ENTRY_ID = `\0${SANDBOX_ENTRY_ID}`

const RELATIVE_SPECIFIER_RE = /^\.\.?(?:[/\\]|$)/
const WINDOWS_ABS_RE = /^[A-Za-z]:[/\\]/

export interface CodeblockSandboxPluginOptions {
  /** 生成物根目录（相对 Vite root），用于内置 `*.meta.js` 扫描模式，默认 `src/generated`。 */
  readonly generatedDir?: string
  /** 围栏 `meta` 中识别沙箱代码块的标记名，默认 `sandbox`。 */
  readonly flag?: string
  /** 沙箱 HTML 文件名（可含子目录，如 `sandbox/index.html`），默认 `__codeblock-sandbox.html`。 */
  readonly sandboxHtmlFile?: string
  /**
   * 自定义沙箱入口提供器（静态列表或异步工厂）。
   * 提供后将跳过内置 `*.meta.js` 扫描，使插件可直接服务任意 Vite 项目。
   */
  readonly entries?:
    | readonly SandboxEntryRecord[]
    | ((context: SandboxEntriesContext) => readonly SandboxEntryRecord[] | Promise<readonly SandboxEntryRecord[]>)
  /** dev 模式下触发 manifest 缓存失效的文件过滤函数。 */
  readonly watchFilter?: (file: string) => boolean
  /** 自定义 Guest 引导入口模块路径（替代内置 `mountSandboxClient(manifest)` 引导代码）。 */
  readonly clientEntry?: string
  /** 沙箱 HTML `<title>`，默认 `Codeblock Sandbox`。 */
  readonly title?: string
  /** 沙箱 HTML `<html lang="...">`，默认 `en`。 */
  readonly lang?: string
  /** 追加注入到 `</head>` 前的自定义 HTML 片段（如字体 `<link>` 或 `<meta>`）。 */
  readonly head?: string
}

function normalizeClientEntry(entry: string, config: ResolvedConfig): string {
  if (entry.startsWith('virtual:') || entry.startsWith('\0')) {
    return entry
  }

  const normalizedRoot = path.resolve(config.root)
  const isRelative = RELATIVE_SPECIFIER_RE.test(entry)
  const isFsAbsolute = path.isAbsolute(entry) || WINDOWS_ABS_RE.test(entry)

  if (!isRelative && !isFsAbsolute) {
    return entry
  }

  const resolvedAbs = isRelative ? path.resolve(normalizedRoot, entry) : path.resolve(entry)
  if (isPathInsideDir(normalizedRoot, resolvedAbs)) {
    const rel = path.relative(normalizedRoot, resolvedAbs).split(path.sep).join('/')
    return `/${rel}`
  }

  // root-relative specifier（如 /src/sandbox-client.ts）原样保留
  if (!isRelative && entry.startsWith('/')) {
    return entry
  }

  const posixAbs = resolvedAbs.split(path.sep).join('/')
  if (config.command === 'serve') {
    return posixAbs.startsWith('/') ? `/@fs${posixAbs}` : `/@fs/${posixAbs}`
  }
  return posixAbs
}

function renderBootstrapSource(clientEntry: string | undefined, config: ResolvedConfig | undefined): string {
  if (clientEntry) {
    const resolvedEntry = config ? normalizeClientEntry(clientEntry, config) : clientEntry
    return `import ${JSON.stringify(resolvedEntry)}`
  }
  return [
    `import { mountSandboxClient } from '@greypan/codeblock-sandbox/client'`,
    `import manifest from '${SANDBOX_MANIFEST_ID}'`,
    `void mountSandboxClient(manifest)`
  ].join('\n')
}

/**
 * Vite 代码块沙箱插件：
 * - 工厂函数零副作用，仅在 `buildStart` (`order: 'post', sequential: true`) 与请求阶段按需工作；
 * - 支持自定义 `entries`（任意 Vite 项目）与内置 `*.meta.js` 扫描（`md-to-meta` 零配置）；
 * - 严格区分 `config.command === 'build'` 与 dev 中间件，支持任意 `base`、嵌套 HTML 路径与按需分包。
 */
export function codeblockSandboxPlugin(options: CodeblockSandboxPluginOptions = {}): Plugin {
  const generatedDir = options.generatedDir ?? 'src/generated'
  const flag = options.flag ?? DEFAULT_SANDBOX_FLAG
  const sandboxHtmlFile = normalizeSandboxHtmlFile(options.sandboxHtmlFile)
  const title = options.title ?? 'Codeblock Sandbox'
  const lang = options.lang ?? 'en'

  let config: ResolvedConfig | undefined
  let chunkRef: string | undefined

  const resolveEntries = async (resolved: ResolvedConfig): Promise<SandboxEntryRecord[]> => {
    if (typeof options.entries === 'function') {
      const custom = await options.entries({ root: resolved.root, command: resolved.command })
      return normalizeEntries(custom)
    }
    if (options.entries) {
      return normalizeEntries(options.entries)
    }
    return collectSandboxManifest(resolved.root, generatedDir, flag)
  }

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

    async load(id) {
      if (id === RESOLVED_ENTRY_ID) {
        return `${renderBootstrapSource(options.clientEntry, config)}\n`
      }
      if (id === RESOLVED_MANIFEST_ID) {
        if (!config) return 'export default {}\n'
        const entries = await resolveEntries(config)
        return renderManifestModule(entries, config.command === 'serve' ? config.base : undefined)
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
      const scriptHref = relativeAssetHref(sandboxHtmlFile, fileName)
      const html = renderSandboxHtml(`    <script type="module" src="${escapeHtml(scriptHref)}"></script>`, {
        title,
        lang,
        head: options.head,
        cssUrls: cssFiles.map(file => relativeAssetHref(sandboxHtmlFile, file))
      })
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

      const shouldInvalidate =
        options.watchFilter ?? ((file: string) => isPathInsideDir(absGeneratedDir, file) && file.endsWith('.meta.js'))

      const invalidateManifest = (file: string): void => {
        if (!shouldInvalidate(file)) return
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
            const bootstrap = renderBootstrapSource(options.clientEntry, server.config)
            const rawHtml = renderSandboxHtml(`    <script type="module">\n${bootstrap}\n    </script>`, {
              title,
              lang,
              head: options.head
            })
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
