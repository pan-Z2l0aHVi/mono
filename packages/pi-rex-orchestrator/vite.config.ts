import type { UserConfig } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isVerbose = isCI || Boolean(process.env.MONO_VERBOSE_LOGS)
const isTurbo = Boolean(process.env.TURBO_HASH?.trim())

export default {
  test: {
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only',
    ...(isTurbo ? { maxWorkers: 2 } : {})
  }
} satisfies UserConfig
