import { adapter } from '@greypan/wuchale-vue'
import { defaultHeuristic, defineConfig } from 'wuchale'

export default defineConfig({
  locales: ['zh-CN', 'en'],
  adapters: {
    main: adapter({
      files: {
        include: 'src/**/*.vue',
        ignore: ['src/generated/**', 'sandbox/**', '**/__tests__/**', 'src/app/components/boot-error/index.vue']
      },
      heuristic: (text, file) => (/\p{Script=Han}/u.test(text.body) ? defaultHeuristic(text, file) : false)
    })
  },
  dev: 'read',
  ai: null
})
