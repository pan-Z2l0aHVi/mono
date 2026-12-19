import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { vendorCodeSplittingGroups } from '@greypan/monorepo-kit/vite'
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiCodeSplittingGroups, webUiOptimizeDeps } from '@greypan/web-ui/vite'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite-plus'
import { wuchale } from 'wuchale/vite'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isVerbose = isCI || Boolean(process.env.MONO_VERBOSE_LOGS)
const appDir = path.dirname(fileURLToPath(import.meta.url))
const interweaveDemoDistDir = path.resolve(appDir, '../interweave-demo/dist')
const DEMO_MOUNT_PREFIX = '/mono/interweave-demo'

const MIME_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
}

function createInterweaveDemoMiddleware() {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = req.url ?? '/'
    const [pathname, search = ''] = rawUrl.split('?')

    if (pathname === DEMO_MOUNT_PREFIX) {
      res.statusCode = 302
      res.setHeader('Location', `${DEMO_MOUNT_PREFIX}/${search ? `?${search}` : ''}`)
      res.end()
      return
    }

    if (!pathname.startsWith(`${DEMO_MOUNT_PREFIX}/`)) {
      next()
      return
    }

    const indexPath = path.join(interweaveDemoDistDir, 'index.html')
    if (!fs.existsSync(indexPath)) {
      res.statusCode = 503
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end(
        '<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:24px;background:#0b1020;color:#e2e8f0">Interweave demo build not found. Run <code>pnpm dev:official-website</code> or <code>pnpm exec turbo build --filter=@greypan/interweave-demo</code>.</body>'
      )
      return
    }

    const relativeSubpath = decodeURIComponent(pathname.slice(`${DEMO_MOUNT_PREFIX}/`.length))
    const resolvedTarget = path.resolve(interweaveDemoDistDir, relativeSubpath || 'index.html')
    const relCheck = path.relative(interweaveDemoDistDir, resolvedTarget)
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
      res.statusCode = 403
      res.end('Forbidden')
      return
    }

    let filePath = resolvedTarget
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      if (path.extname(relativeSubpath)) {
        res.statusCode = 404
        res.end('Not Found')
        return
      }
      filePath = indexPath
    }

    const ext = path.extname(filePath).toLowerCase()
    res.statusCode = 200
    res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream')
    res.setHeader('Cache-Control', 'no-cache')
    fs.createReadStream(filePath).pipe(res)
  }
}

function interweaveDemoStaticMountPlugin(): Plugin {
  const middleware = createInterweaveDemoMiddleware()
  return {
    name: 'interweave-demo-static-mount',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    }
  }
}

export default defineConfig({
  logLevel: isVerbose ? 'info' : 'warn',
  resolve: {
    tsconfigPaths: true
  },
  build: {
    reportCompressedSize: isVerbose,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            ...webUiCodeSplittingGroups(),
            ...vendorCodeSplittingGroups({
              framework: 'react',
              thirdParty: ['@tanstack/react-router', 'overlayscrollbars', 'overlayscrollbars-react']
            })
          ]
        }
      }
    }
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom/client',
      '@tanstack/react-router',
      'overlayscrollbars',
      'overlayscrollbars-react',
      'wuchale',
      ...webUiOptimizeDeps
    ]
  },
  test: {
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only',
    maxWorkers: isCI ? 2 : undefined,
    env: { CI: isCI ? 'true' : '' },
    attachmentsDir: '.vitest-attachments',
    environment: 'jsdom',
    include: ['src/**/*.spec.ts', 'src/**/*.spec.tsx']
  },
  plugins: [
    interweaveDemoStaticMountPlugin(),
    wuchale({ configPath: fileURLToPath(new URL('./wuchale.config.js', import.meta.url)) }),
    tanstackRouter({
      target: 'react',
      routesDirectory: './src/pages',
      routeFileIgnorePrefix: '-',
      routeFileIgnorePattern: '__tests__',
      autoCodeSplitting: true,
      codeSplittingOptions: {
        // 首屏实际路由为 /interweave（由 / 重定向而来）：保持同步不拆 chunk，其余产品子路由自动拆分。
        splitBehavior: ({ routeId }) => (routeId === '/interweave/' ? [] : undefined)
      }
    }),
    unpluginWebComponents({
      tagPrefix: 'web-ui',
      packageName: '@greypan/web-ui',
      sideEffects: true
    }),
    react({
      compiler: true,
      exclude: [/\/node_modules\//, /\/packages\/[^/]+\/dist\//]
    }),
    tailwindcss()
  ],
  base: process.env.GITHUB_BASE_PATH || '/',
  css: {
    transformer: 'lightningcss'
  },
  server: {
    host: true,
    fs: {
      allow: [searchForWorkspaceRoot(process.cwd())]
    }
  }
})
