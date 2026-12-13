import type { UserConfig } from 'vite-plus'

const isVerbose = Boolean(process.env.CI || process.env.MONO_VERBOSE_LOGS)

export default {
  pack: {
    logLevel: isVerbose ? 'info' : 'warn',
    report: isVerbose,
    entry: 'src/index.ts',
    dts: true,
    tsconfig: './tsconfig.node.json'
  },
  test: {
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only'
  }
} satisfies UserConfig
