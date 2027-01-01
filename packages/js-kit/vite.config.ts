import { resolve } from 'node:path'

import type { UserConfig } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isTestVerbose = !['', '0', 'false'].includes(process.env.MONO_VERBOSE_LOGS ?? '')
const isVerbose = isCI || isTestVerbose
const isTurbo = Boolean(process.env.TURBO_HASH?.trim())

export default {
  resolve: {
    tsconfigPaths: true
  },
  pack: {
    logLevel: isVerbose ? 'info' : 'warn',
    report: isVerbose,
    entry: {
      index: resolve(import.meta.dirname, 'src/index.ts'),
      // 这三个子目录只有纯转发的 barrel，`unbundle` 会把它们拍平进叶子模块，不产
      // `index.js` / `index.d.ts`，而 `exports` 的 `./*` 正指向它们。键要写成
      // `<dir>/index`，产物落点由键决定（写成 `timer` 会得到 `dist/timer.js`）。
      'paradigm/index': resolve(import.meta.dirname, 'src/paradigm/index.ts'),
      'plugin-system/index': resolve(import.meta.dirname, 'src/plugin-system/index.ts'),
      'timer/index': resolve(import.meta.dirname, 'src/timer/index.ts')
    },
    // 产物保持与源码树一一对应：exports 的 `./*` 通配依赖这个目录结构。
    unbundle: true,
    root: resolve(import.meta.dirname, 'src'),
    // pack 在 node 平台默认输出 `.mjs` / `.d.mts`，而 exports 指向 `.js` / `.d.ts`。
    fixedExtension: false,
    // 本地保留 sourcemap 方便调试，CI 发布产物同步关闭 JS 与声明映射，
    // 避免 npm tarball 携带大体积 `.map` 及指向未打包 `../../src/` 的悬空引用。
    sourcemap: !isCI,
    dts: {
      sourcemap: !isCI
    },
    tsconfig: './tsconfig.app.json'
  },
  test: {
    reporters: isTestVerbose ? ['default'] : ['agent'],
    silent: isTestVerbose ? false : 'passed-only',
    ...(isTurbo ? { maxWorkers: 2 } : {})
  }
} satisfies UserConfig
