import { adapter as jsx, jsxDefaultHeuristic } from '@wuchale/jsx'
import { defineConfig } from 'wuchale'

export default defineConfig({
  locales: ['zh-CN', 'en'],
  adapters: {
    main: jsx({
      loader: 'react',
      files: {
        include: 'src/**/*.{ts,tsx}',
        ignore: ['**/*.d.ts', '**/__tests__/**', 'src/routeTree.gen.ts']
      },
      heuristic: (text, file) => (/\p{Script=Han}/u.test(text.body) ? jsxDefaultHeuristic(text, file) : false)
    })
  },
  dev: 'read',
  ai: null
})
