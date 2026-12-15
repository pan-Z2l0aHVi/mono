import { adapter as jsx, jsxDefaultHeuristic } from '@wuchale/jsx'
import { defineConfig } from 'wuchale'

// 壳文案（导航之外的界面文字）中文为源、英文为译文。文档正文与示例代码由 md-to-meta 按语种
// 生成，不经 wuchale 抽取，所以这里的 include 必须把它们排除在外；同时限制只抽取含汉字的文本，
// 并沿用 jsxDefaultHeuristic 过滤模块顶层常量（如 ZH_CN_LABEL = '简体中文'）与纯英文技术标识。
export default defineConfig({
  locales: ['zh-CN', 'en'],
  adapters: {
    main: jsx({
      loader: 'react',
      files: {
        include: 'src/**/*.{ts,tsx}',
        ignore: ['**/*.d.ts', 'src/generated/**', '**/__tests__/**', 'src/type-fixtures/**', 'src/routeTree.gen.ts']
      },
      heuristic: (text, file) => (/\p{Script=Han}/u.test(text.body) ? jsxDefaultHeuristic(text, file) : false)
    })
  },
  dev: 'read',
  ai: null
})
