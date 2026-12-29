import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { createServer } from 'vite'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { iconsDevPlugin } from '../index'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function writeMinimalIconsPackage(rootDir: string): string {
  const pkgDir = path.join(rootDir, 'node_modules', '@greypan', 'icons')
  const setsDir = path.join(pkgDir, 'dist', 'sets')
  fs.mkdirSync(setsDir, { recursive: true })
  fs.writeFileSync(
    path.join(pkgDir, 'package.json'),
    JSON.stringify({
      name: '@greypan/icons',
      version: '0.2.0',
      type: 'module',
      sideEffects: false,
      exports: {
        '.': './dist/index.js',
        './*': './dist/sets/*.js'
      }
    })
  )
  fs.writeFileSync(path.join(pkgDir, 'dist', 'index.js'), "export * from './sets/lucide.js'\n")
  fs.writeFileSync(
    path.join(setsDir, 'lucide.js'),
    [
      'export const lucideSearch = {"body":"<circle cx=\\"11\\" cy=\\"11\\" r=\\"8\\"/>","width":24,"height":24}',
      'export const lucideUnused = {"body":"<path d=\\"M0 0h24v24\\"/>","width":24,"height":24}',
      ''
    ].join('\n')
  )
  fs.writeFileSync(
    path.join(setsDir, 'lucide.d.ts'),
    [
      "import type { IconifyIcon as I } from '@iconify/types'",
      'export declare const lucideSearch: I, lucideUnused: I',
      ''
    ].join('\n')
  )
  return setsDir
}

function writeAppFixture(appDir: string): void {
  fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: 'fixture-app', type: 'module' }))
  fs.mkdirSync(path.join(appDir, 'src'), { recursive: true })
  fs.writeFileSync(
    path.join(appDir, 'index.html'),
    '<!doctype html><html><body><script type="module" src="/src/main.ts"></script></body></html>\n'
  )
  fs.writeFileSync(
    path.join(appDir, 'src', 'main.ts'),
    "import { lucideSearch } from '@greypan/icons/lucide'\nexport const icon = lucideSearch\n"
  )
}

describe('iconsDevPlugin Vite dev server e2e', () => {
  it('真实 HTTP 请求单图标虚拟模块仅返回目标图标且不含兜底 inline sourcemap', async () => {
    const appDir = makeTempDir('icons-vite-e2e-')
    writeAppFixture(appDir)
    const setsDir = writeMinimalIconsPackage(appDir)

    const server = await createServer({
      root: appDir,
      configFile: false,
      logLevel: 'silent',
      cacheDir: path.join(appDir, '.vite-cache'),
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [iconsDevPlugin({ setsDir })],
      server: {
        port: 0,
        host: '127.0.0.1',
        strictPort: false
      }
    })

    try {
      await server.listen()
      const addr = server.httpServer?.address() as AddressInfo | null
      if (!addr) throw new Error('Expected Vite dev server httpServer to bind an ephemeral port')
      const baseUrl = `http://127.0.0.1:${addr.port}`

      // 1. 验证 transformRequest 经过 importAnalysis 已改写并解析为单图标虚拟模块 ID
      const transformed = await server.environments.client.transformRequest('/src/main.ts')
      expect(transformed?.code).toContain('/@id/__x00__greypan-icon:lucide:lucideSearch')
      expect(transformed?.code).not.toContain("'@greypan/icons/lucide'")

      // 2. 验证真实 HTTP 响应体仅含单图标且无 fallback inline sourcemap
      const res = await fetch(`${baseUrl}/@id/__x00__greypan-icon:lucide:lucideSearch`)
      expect(res.status).toBe(200)
      const body = await res.text()
      expect(body).toContain('export const lucideSearch =')
      expect(body).toContain('<circle cx=\\"11\\" cy=\\"11\\" r=\\"8\\"/>')
      expect(body).not.toContain('lucideUnused')
      expect(body).not.toContain('sourceMappingURL=data:application/json')

      // 3. 验证 SSR 环境可执行且返回预期 IconifyIcon 对象
      const mod = await server.ssrLoadModule('/src/main.ts')
      expect(mod.icon).toEqual({
        body: '<circle cx="11" cy="11" r="8"/>',
        width: 24,
        height: 24
      })
    } finally {
      await server.close()
    }
  })

  it('对照验证 optimizeDeps 默认扫描下 iconsDevPlugin 是否阻止整集预打包', async () => {
    const controlDir = makeTempDir('icons-vite-opt-control-')
    writeAppFixture(controlDir)
    writeMinimalIconsPackage(controlDir)

    const experimentDir = makeTempDir('icons-vite-opt-exp-')
    writeAppFixture(experimentDir)
    const expSetsDir = writeMinimalIconsPackage(experimentDir)

    const controlCacheDir = path.join(controlDir, '.vite-control')
    const expCacheDir = path.join(experimentDir, '.vite-exp')

    const readOptimizedDepKeys = (cacheDir: string): string[] => {
      const metaPath = path.join(cacheDir, 'deps', '_metadata.json')
      if (!fs.existsSync(metaPath)) return []
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { optimized?: Record<string, unknown> }
      return Object.keys(meta.optimized ?? {})
    }

    const collectOptimizedDepKeys = (cacheDir: string, depsOptimizer: unknown): string[] => {
      const meta = (
        depsOptimizer as
          | {
              metadata?: { optimized?: Record<string, unknown>; discovered?: Record<string, unknown> }
            }
          | null
          | undefined
      )?.metadata
      return [
        ...new Set([
          ...readOptimizedDepKeys(cacheDir),
          ...Object.keys(meta?.optimized ?? {}),
          ...Object.keys(meta?.discovered ?? {})
        ])
      ]
    }

    const controlServer = await createServer({
      root: controlDir,
      configFile: false,
      logLevel: 'silent',
      cacheDir: controlCacheDir,
      server: { port: 0, host: '127.0.0.1', strictPort: false }
    })
    let controlDeps: string[] = []
    try {
      await controlServer.listen()
      const addr = controlServer.httpServer?.address() as AddressInfo | null
      if (!addr) throw new Error('Expected controlServer httpServer to bind an ephemeral port')
      await controlServer.environments.client.depsOptimizer?.scanProcessing
      const res = await fetch(`http://127.0.0.1:${addr.port}/src/main.ts`)
      expect(res.ok).toBe(true)
      await res.body?.cancel()
      await controlServer.environments.client.depsOptimizer?.scanProcessing
      controlDeps = collectOptimizedDepKeys(controlCacheDir, controlServer.environments.client.depsOptimizer)
    } finally {
      await controlServer.close()
    }

    const expServer = await createServer({
      root: experimentDir,
      configFile: false,
      logLevel: 'silent',
      cacheDir: expCacheDir,
      plugins: [iconsDevPlugin({ setsDir: expSetsDir })],
      server: { port: 0, host: '127.0.0.1', strictPort: false }
    })
    let expDeps: string[] = []
    try {
      await expServer.listen()
      const addr = expServer.httpServer?.address() as AddressInfo | null
      if (!addr) throw new Error('Expected expServer httpServer to bind an ephemeral port')
      await expServer.environments.client.depsOptimizer?.scanProcessing
      const res = await fetch(`http://127.0.0.1:${addr.port}/src/main.ts`)
      expect(res.ok).toBe(true)
      await res.body?.cancel()
      await expServer.environments.client.depsOptimizer?.scanProcessing
      expDeps = collectOptimizedDepKeys(expCacheDir, expServer.environments.client.depsOptimizer)
    } finally {
      await expServer.close()
    }

    // 先确认对照组确实扫描/预打包了 @greypan/icons/lucide（防止假阴性），再观察实验组
    expect(controlDeps.some(dep => dep.includes('@greypan/icons/lucide'))).toBe(true)
    expect(expDeps.some(dep => dep.includes('@greypan/icons/lucide'))).toBe(false)
  })
})
