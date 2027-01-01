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
    // 根入口：纯类型导出（兼容全仓已入库 *.meta.d.ts 的 `import type { MetaNode }`）。
    {
      ...packLog,
      entry: 'src/index.ts',
      dts: true,
      tsconfig: './tsconfig.node.json'
    },
    // 纯契约子路径：类名常量、visibleText/lineCountOf、DocError 与节点类型，零运行时依赖。
    {
      ...packLog,
      entry: 'src/contract.ts',
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    // 浏览器表格横向滚动容器辅助：零第三方依赖，供宿主按溢出态同步 tabindex 与区域语义。
    {
      ...packLog,
      entry: { 'scrollable-table': 'src/browser/scrollable-table.ts' },
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    // 浏览器运行时子路径：parseMarkdown + highlightRuntime + contract，模块图不得触及 node: 与 vite/fs。
    {
      ...packLog,
      entry: { 'browser/index': 'src/browser/index.ts' },
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    // Node 运行面：生成编排、meta 序列化、落盘/校验与 CLI 函数。
    {
      ...packLog,
      entry: { 'node/index': 'src/node/index.ts' },
      dts: true,
      tsconfig: './tsconfig.node.json'
    },
    // Vite 插件薄适配层：mdToMeta 生成插件 + mdToMetaTheme 虚拟主题插件。
    {
      ...packLog,
      entry: 'src/vite.ts',
      dts: true,
      tsconfig: './tsconfig.node.json'
    },
    // headless CLI 可执行入口：`md-to-meta check|write <app-dir>`，bin 指到 dist/cli-exec.mjs。
    {
      ...packLog,
      entry: { 'cli-exec': 'src/node/cli-exec.ts' },
      tsconfig: './tsconfig.node.json'
    }
  ],
  test: {
    reporters: isTestVerbose ? ['default'] : ['agent'],
    silent: isTestVerbose ? false : 'passed-only',
    ...(isTurbo ? { maxWorkers: 2 } : {})
  }
} satisfies UserConfig
