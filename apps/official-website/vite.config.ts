import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import depsReload from '@greypan/deps-reload/vite'
import { iconsDevPlugin, withoutIconOptimizeDeps } from '@greypan/icons/vite'
import {
  baseTestConfig,
  preloadChunksPlugin,
  resolveAppLogLevel,
  resolveBuildEnv,
  seoStaticPagesPlugin,
  testPorts,
  vendorCodeSplittingGroups
} from '@greypan/monorepo-kit/vite'
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiCodeSplittingGroups, webUiOptimizeDeps } from '@greypan/web-ui/vite'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite-plus'
import { playwright } from 'vite-plus/test/browser-playwright'
import { wuchale } from 'wuchale/vite'

import { createOfficialWebsiteSeoOptions } from './seo-config.ts'

const { isVerbose } = resolveBuildEnv()
const appDir = path.dirname(fileURLToPath(import.meta.url))

interface SiblingDemoMount {
  mountPrefix: string
  distDir: string
  packageName: string
  label: string
}

const SIBLING_DEMO_MOUNTS: SiblingDemoMount[] = [
  {
    mountPrefix: '/mono/interweave-demo',
    distDir: path.resolve(appDir, '../interweave-demo/dist'),
    packageName: '@greypan/interweave-demo',
    label: 'Interweave demo'
  }
]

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

function createSiblingDemoMiddleware(mounts: SiblingDemoMount[]) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = req.url ?? '/'
    const [pathname, search = ''] = rawUrl.split('?')

    for (const mount of mounts) {
      if (pathname === mount.mountPrefix) {
        res.statusCode = 302
        res.setHeader('Location', `${mount.mountPrefix}/${search ? `?${search}` : ''}`)
        res.end()
        return
      }

      if (!pathname.startsWith(`${mount.mountPrefix}/`)) {
        continue
      }

      const indexPath = path.join(mount.distDir, 'index.html')
      if (!fs.existsSync(indexPath)) {
        res.statusCode = 503
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(
          `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:24px;background:#0b1020;color:#e2e8f0">${mount.label} build not found. Run <code>pnpm dev:official-website</code> or <code>pnpm exec turbo build --filter=${mount.packageName}</code>.</body>`
        )
        return
      }

      const relativeSubpath = decodeURIComponent(pathname.slice(`${mount.mountPrefix}/`.length))
      const resolvedTarget = path.resolve(mount.distDir, relativeSubpath || 'index.html')
      const relCheck = path.relative(mount.distDir, resolvedTarget)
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
      return
    }

    next()
  }
}

function siblingDemoStaticMountPlugin(mounts: SiblingDemoMount[]): Plugin {
  const middleware = createSiblingDemoMiddleware(mounts)
  return {
    name: 'sibling-demo-static-mount',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    }
  }
}

export default defineConfig(({ command, mode }) => {
  const isTest = mode === 'test' || Boolean(process.env.VITEST)
  return {
    logLevel: resolveAppLogLevel(command, mode),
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
        ...withoutIconOptimizeDeps(webUiOptimizeDeps),
        '@greypan/web-ui > @greypan/browser-kit > copy-to-clipboard',
        '@greypan/web-ui > @greypan/browser-kit > nanoid',
        '@greypan/web-ui > @greypan/js-kit > remeda',
        ...(isTest ? ['@testing-library/react', 'axe-core'] : [])
      ]
    },
    test: {
      ...baseTestConfig(),
      projects: [
        {
          extends: true,
          test: {
            name: 'jsdom',
            environment: 'jsdom',
            include: ['src/**/*.spec.ts', 'src/**/*.spec.tsx'],
            exclude: ['src/**/*.browser.spec.ts', 'src/**/*.browser.spec.tsx']
          }
        },
        {
          extends: true,
          test: {
            name: 'browser',
            include: ['src/**/*.browser.spec.ts', 'src/**/*.browser.spec.tsx'],
            setupFiles: ['./src/__tests__/act-setup.ts'],
            browser: {
              enabled: true,
              headless: true,
              provider: playwright(),
              instances: [{ browser: 'chromium' }]
            }
          }
        }
      ]
    },
    plugins: [
      testPorts({ project: 'official-website', testName: 'browser' }),
      iconsDevPlugin(),
      siblingDemoStaticMountPlugin(SIBLING_DEMO_MOUNTS),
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
      depsReload([
        {
          name: '@greypan/app-scrollbars',
          path: path.resolve(appDir, '../../packages/app-scrollbars'),
          extensions: ['.mjs', '.css']
        },
        {
          name: '@greypan/asset-cdn',
          path: path.resolve(appDir, '../../packages/asset-cdn'),
          extensions: ['.mjs']
        },
        { name: '@greypan/web-ui', path: path.resolve(appDir, '../../packages/web-ui') },
        { name: '@greypan/js-kit', path: path.resolve(appDir, '../../packages/js-kit') },
        { name: '@greypan/browser-kit', path: path.resolve(appDir, '../../packages/browser-kit') }
      ]),
      tailwindcss(),
      preloadChunksPlugin({ patterns: [/(?:^|\/)main\.0\.zh-CN\.compiled-[^/]+\.js$/] }),
      seoStaticPagesPlugin(createOfficialWebsiteSeoOptions(undefined, process.env.GITHUB_BASE_PATH || '/'))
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
  }
})
