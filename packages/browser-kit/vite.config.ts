import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import { testPorts } from '@greypan/monorepo-kit/vite'
import { defineConfig, type Plugin } from 'vite-plus'
import { playwright } from 'vite-plus/test/browser-playwright'

/**
 * Vitest 5 的 `@vitest/browser` 不再把 `/mockServiceWorker.js` 解析到
 * `msw/mockServiceWorker.js`（v4 内置这条映射，v5 移除了 MSW 集成）。缺少这个脚本时
 * MSW 的 `start()` 会在 `beforeAll` 直接失败，整个浏览器 spec 无法执行。
 */
function mswServiceWorker(): Plugin {
  const workerScript = readFileSync(createRequire(import.meta.url).resolve('msw/mockServiceWorker.js'))

  return {
    name: 'greypan:msw-service-worker',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/mockServiceWorker.js') {
          next()
          return
        }

        res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        res.setHeader('Service-Worker-Allowed', '/')
        res.end(workerScript)
      })
    }
  }
}

const isVerbose = Boolean(process.env.CI || process.env.MONO_VERBOSE_LOGS)

export default defineConfig({
  resolve: {
    tsconfigPaths: true
  },
  optimizeDeps: {
    include: ['copy-to-clipboard', 'nanoid', 'msw', 'msw/browser', '@total-typescript/shoehorn']
  },
  // 浏览器 spec 与 dev server 都走这里的 Vite 插件；构建见 `pack`。
  // testPorts() 通过零配置确定性哈希把本包的测试端口段写进下面的 `test.api`，
  // host 与 strictPort 由它一起给出；分槽与偏移的理由见 docs/agents/build.md 的「浏览器测试端口与本地 HTTPS」。
  plugins: [mswServiceWorker(), testPorts({ project: 'browser-kit' })],
  pack: {
    logLevel: isVerbose ? 'info' : 'warn',
    report: isVerbose,
    entry: {
      index: resolve(import.meta.dirname, 'src/index.ts'),
      // tracker 子目录只有纯转发的 barrel，`unbundle` 会把它拍平进叶子模块，不产
      // `index.js` / `index.d.ts`，而 `exports` 的 `./*` 正指向它。键要写成
      // `<dir>/index`，产物落点由键决定。
      'tracker/index': resolve(import.meta.dirname, 'src/tracker/index.ts')
    },
    // 产物保持与源码树一一对应：exports 的 `./*` 通配依赖这个目录结构。
    unbundle: true,
    root: resolve(import.meta.dirname, 'src'),
    platform: 'browser',
    target: ['chrome111', 'edge111', 'safari16.4', 'ios16.4', 'firefox128'],
    // pack 在 node 平台默认输出 `.mjs` / `.d.mts`，而 exports 指向 `.js` / `.d.ts`。
    fixedExtension: false,
    sourcemap: true,
    dts: {
      // 顶层 sourcemap 会给 `.d.ts` 也写 sourceMappingURL，只有同时打开声明映射才不会
      // 留下指向不存在文件的引用。
      sourcemap: true
    },
    tsconfig: './tsconfig.app.json'
  },
  test: {
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only',
    env: { CI: process.env.CI ?? '' },
    // 仓库把测试证据路径固定为 `.vitest-attachments`（`.gitignore` 与 docs/agents
    // 登记的就是它）；Vitest 5 的默认目录是 `.vitest/attachments`，这里显式钉住。
    attachmentsDir: '.vitest-attachments',
    // Tracker specs share browser globals and one MSW service worker.
    fileParallelism: false,
    browser: {
      provider: playwright(),
      enabled: true,
      headless: true,
      instances: [{ browser: 'chromium' }]
    },
    setupFiles: ['./src/__tests__/setup.ts']
  }
})
