import type { UserConfig } from 'vite-plus'

const isVerbose = Boolean(process.env.CI || process.env.MONO_VERBOSE_LOGS)

export default {
  test: {
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only'
  }
} satisfies UserConfig
