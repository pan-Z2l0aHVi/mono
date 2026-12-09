import type { UserConfig } from 'vite-plus'

export default {
  pack: [
    {
      entry: 'src/index.ts',
      dts: true,
      tsconfig: './tsconfig.node.json'
    },
    // 纯契约子路径：类名常量与 visibleText/lineCountOf，零运行时依赖，
    // 宿主运行时与浏览器测试只引它，不经根入口拖入 shiki/tinyglobby。
    {
      entry: 'src/contract.ts',
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    // 浏览器表格横向滚动容器辅助：零运行时依赖，供宿主按溢出态同步 tabindex 与区域语义。
    {
      entry: 'src/scrollable-wrap.ts',
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    // 浏览器运行时子路径：parseMarkdown（hash/highlight 可注入）+ highlightRuntime + 契约常量。
    // 模块图不得触及 node: 与 vite/fs——`runtime-graph` 测试钉住这条边界。
    {
      entry: 'src/runtime.ts',
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    // headless CLI：`md-to-meta check|write <app-dir>`，bin 指到 dist/cli.mjs。
    {
      entry: 'src/cli.ts',
      tsconfig: './tsconfig.node.json'
    }
  ]
} satisfies UserConfig
