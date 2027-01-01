import { resolve } from 'node:path'

import { defineConfig } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isTestVerbose = !['', '0', 'false'].includes(process.env.MONO_VERBOSE_LOGS ?? '')
const isVerbose = isCI || isTestVerbose
const isTurbo = Boolean(process.env.TURBO_HASH?.trim())

export default defineConfig({
  pack: {
    logLevel: isVerbose ? 'info' : 'warn',
    report: isVerbose,
    entry: {
      index: resolve(import.meta.dirname, 'src/index.ts')
    },
    platform: 'neutral',
    target: ['chrome111', 'edge111', 'safari16.4', 'ios16.4', 'firefox128'],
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
    env: { CI: isCI ? 'true' : '' },
    include: ['src/**/*.spec.ts'],
    ...(isTurbo ? { maxWorkers: 2 } : {})
  }
})
