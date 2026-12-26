import type { UserConfig } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isVerbose = isCI || Boolean(process.env.MONO_VERBOSE_LOGS)
const isTurbo = Boolean(process.env.TURBO_HASH?.trim())
const packLog = {
  logLevel: isVerbose ? 'info' : 'warn',
  report: isVerbose
} as const

export default {
  pack: [
    {
      ...packLog,
      entry: {
        index: 'src/index.ts',
        core: 'src/core/index.ts',
        client: 'src/client/index.ts'
      },
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    {
      ...packLog,
      entry: {
        vite: 'src/vite/index.ts'
      },
      dts: true,
      tsconfig: './tsconfig.node.json'
    }
  ],
  test: {
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only',
    ...(isTurbo ? { maxWorkers: 2 } : {})
  }
} satisfies UserConfig
