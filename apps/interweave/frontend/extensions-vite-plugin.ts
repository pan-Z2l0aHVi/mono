import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { build as viteBuild, type Plugin } from 'vite-plus'

interface BuiltinExtensionEntry {
  id: string
  slot: string
  cleanEntry: string
  urlPath: string
  sourceAbs: string
}

function discoverBuiltinEntries(extensionsRoot: string): BuiltinExtensionEntry[] {
  const entries: BuiltinExtensionEntry[] = []
  if (!existsSync(extensionsRoot)) return entries
  for (const dirEntry of readdirSync(extensionsRoot, { withFileTypes: true })) {
    if (!dirEntry.isDirectory()) continue
    const id = dirEntry.name
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) continue
    const manifestPath = path.join(extensionsRoot, id, 'manifest.json')
    if (!existsSync(manifestPath)) continue
    let manifest: { frontend?: Record<string, { entry?: string }> }
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
        frontend?: Record<string, { entry?: string }>
      }
    } catch {
      continue
    }
    const frontend = manifest.frontend ?? {}
    for (const [slot, cfg] of Object.entries(frontend)) {
      if (!cfg || typeof cfg.entry !== 'string') continue
      const cleanEntry = path.posix.normalize(cfg.entry.replace(/^\.\/+/, ''))
      if (!cleanEntry || cleanEntry.startsWith('/') || cleanEntry.startsWith('..') || cleanEntry.includes('/../'))
        continue
      const sourceRel = cleanEntry.replace(/^frontend\/dist\/(.+)\.js$/, 'frontend/$1.ts')
      const sourceAbs = path.join(extensionsRoot, id, sourceRel)
      if (!existsSync(sourceAbs)) continue
      entries.push({
        id,
        slot,
        cleanEntry,
        urlPath: `/extensions-assets/${id}/${cleanEntry}`,
        sourceAbs
      })
    }
  }
  return entries
}

export function interweaveBuiltinExtensionsPlugin(extensionsRoot: string): Plugin {
  let outDir = 'dist'
  let isBuild = false

  return {
    name: 'interweave-builtin-extensions',
    configResolved(config) {
      outDir = config.build.outDir
      isBuild = config.command === 'build'
    },
    configureServer(server) {
      const entries = discoverBuiltinEntries(extensionsRoot)
      const byUrl = new Map(entries.map(item => [item.urlPath, item]))
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url ?? '').split('?')[0] ?? ''
        const match = byUrl.get(rawUrl)
        if (!match) {
          next()
          return
        }
        void server
          .transformRequest(`/@fs/${match.sourceAbs.replace(/^\/+/, '')}`)
          .then(transformed => {
            if (!transformed) {
              res.statusCode = 404
              res.end('Extension entry not found')
              return
            }
            res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
            res.setHeader('X-Content-Type-Options', 'nosniff')
            res.setHeader('Cache-Control', 'no-store')
            res.end(transformed.code)
          })
          .catch(error => {
            next(error)
          })
      })
    },
    async closeBundle() {
      if (!isBuild) return
      const entries = discoverBuiltinEntries(extensionsRoot)
      for (const item of entries) {
        const targetAbs = path.resolve(outDir, 'extensions-assets', item.id, item.cleanEntry)
        const targetDir = path.dirname(targetAbs)
        const targetFile = path.basename(targetAbs)
        mkdirSync(targetDir, { recursive: true })
        await viteBuild({
          configFile: false,
          logLevel: 'warn',
          build: {
            outDir: targetDir,
            emptyOutDir: false,
            minify: true,
            lib: {
              entry: item.sourceAbs,
              formats: ['es'],
              fileName: () => targetFile
            }
          }
        })
      }
    }
  }
}
