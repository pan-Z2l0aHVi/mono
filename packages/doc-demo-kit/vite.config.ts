import type { UserConfig } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isTestVerbose = !['', '0', 'false'].includes(process.env.MONO_VERBOSE_LOGS ?? '')
const isVerbose = isCI || isTestVerbose
const isTurbo = Boolean(process.env.TURBO_HASH?.trim())
const packLog = {
  logLevel: isVerbose ? 'info' : 'warn',
  report: isVerbose
} as const

export default {
  pack: [
    {
      ...packLog,
      entry: 'src/index.ts',
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    {
      ...packLog,
      // react/vue web-ui demo 共享的组件目录、动态路由查表与搜索索引，不进入通用根入口。
      entry: { 'web-ui-catalog/index': 'src/web-ui-catalog/index.ts' },
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    {
      ...packLog,
      // 构建期 TS→JS 源码转译器：Node 专属子入口，不进浏览器运行时模块图。
      entry: { 'ts-to-js/index': 'src/ts-to-js/index.ts' },
      dts: true,
      tsconfig: './tsconfig.node.json'
    },
    {
      ...packLog,
      // 语料接线 contract test 的宿主装配入口：只有 demo 的 spec 消费，不进运行时主入口。
      entry: { 'testing/index': 'src/testing/index.ts' },
      dts: true,
      tsconfig: './tsconfig.node.json'
    },
    {
      ...packLog,
      // browser mode 的视口设置点：与 testing 分开打包，node:fs 的 contract 入口不把
      // `vite-plus/test/browser` 拖进 jsdom spec 的模块图。
      entry: { 'testing/viewport': 'src/testing/viewport.ts' },
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    {
      ...packLog,
      // 文档版式（标题 permalink 的 # 标记与锚点留白）是三端共享的视觉契约，随包一起发。
      entry: { 'styles/markdown': 'src/styles/markdown.css' },
      // CSS 入口的产物名默认固定为 style.css；unbundle 保留源码树路径，导出名才可预期。
      unbundle: true
    }
  ],
  test: {
    reporters: isTestVerbose ? ['default'] : ['agent'],
    silent: isTestVerbose ? false : 'passed-only',
    ...(isTurbo ? { maxWorkers: 2 } : {})
  }
} satisfies UserConfig
