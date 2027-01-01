import { resolve } from 'node:path'

import type { UserConfig } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isTestVerbose = !['', '0', 'false'].includes(process.env.MONO_VERBOSE_LOGS ?? '')
const isVerbose = isCI || isTestVerbose

export default {
  // 保持单对象字面量（禁止改为数组）：scripts/policies/toolchain-guards.mjs 的
  // pack-target-parity 要求含 browserslist 的公开包在单对象 pack 上声明匹配 BROWSER_TARGET 的 target。
  pack: {
    logLevel: isVerbose ? 'info' : 'warn',
    report: isVerbose,
    entry: {
      'vite/index': resolve(import.meta.dirname, 'src/vite/index.ts')
    },
    root: resolve(import.meta.dirname, 'src'),
    platform: 'node',
    // pack 在 node 平台默认输出 `.mjs` / `.d.mts`，而 exports["./vite"] 指向 `.js` / `.d.ts`。
    fixedExtension: false,
    // 禁止清理 build-icons.ts 先行生成的 dist/sets 与 dist/index。
    clean: false,
    // 与 packages/icons/package.json browserslist 及 BROWSER_TARGET 对齐；
    // 内联字面量以避免反向依赖 @greypan/monorepo-kit（保持 DAG 无环）。
    target: ['chrome111', 'edge111', 'safari16.4', 'ios16.4', 'firefox128'],
    deps: {
      neverBundle: [/^node:/, 'vite']
    },
    sourcemap: !isCI,
    dts: {
      sourcemap: !isCI
    },
    tsconfig: './tsconfig.node.json'
  },
  test: {
    reporters: isTestVerbose ? ['default'] : ['agent'],
    silent: isTestVerbose ? false : 'passed-only',
    env: { CI: isCI ? 'true' : '' },
    attachmentsDir: '.vitest-attachments',
    // 仅运行 vitest 单测，隔离由 test-scripts 独立执行的 scripts/build-icons.test.mjs。
    include: ['src/**/*.spec.ts'],
    ...(process.env.TURBO_HASH?.trim() ? { maxWorkers: 2 as const } : {})
  }
} satisfies UserConfig
