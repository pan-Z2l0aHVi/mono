import type { UserConfig } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isTestVerbose = !['', '0', 'false'].includes(process.env.MONO_VERBOSE_LOGS ?? '')
const isVerbose = isCI || isTestVerbose
const isTurbo = Boolean(process.env.TURBO_HASH?.trim())

export default {
  pack: {
    logLevel: isVerbose ? 'info' : 'warn',
    report: isVerbose,
    dts: true,
    tsconfig: './tsconfig.app.json',
    // 样式由入口模块 `import './style.css'` 带入：保留这行 import，消费方导入本包就会拿到样式，
    // 不必再单独引用一个 CSS subpath。
    css: {
      inject: true
    }
  },
  test: {
    reporters: isTestVerbose ? ['default'] : ['agent'],
    silent: isTestVerbose ? false : 'passed-only',
    ...(isTurbo ? { maxWorkers: 2 } : {})
  }
} satisfies UserConfig
