import { resolve } from 'node:path'

import type { UserConfig } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isTestVerbose = !['', '0', 'false'].includes(process.env.MONO_VERBOSE_LOGS ?? '')
const isVerbose = isCI || isTestVerbose
const isTurbo = Boolean(process.env.TURBO_HASH?.trim())

export default {
  pack: {
    logLevel: isVerbose ? 'info' : 'warn',
    report: isVerbose,
    entry: {
      index: resolve(import.meta.dirname, 'src/index.ts'),
      'client/index': resolve(import.meta.dirname, 'src/client/index.ts'),
      'schema/index': resolve(import.meta.dirname, 'src/schema/index.ts'),
      'stream/index': resolve(import.meta.dirname, 'src/stream/index.ts'),
      'query/index': resolve(import.meta.dirname, 'src/query/index.ts')
    },
    unbundle: true,
    root: resolve(import.meta.dirname, 'src'),
    fixedExtension: false,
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
