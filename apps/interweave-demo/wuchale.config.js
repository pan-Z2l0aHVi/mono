import { adapter as vueAdapter } from '@greypan/wuchale-vue'
import { defineConfig } from 'wuchale'
import { adapter as vanillaAdapter } from 'wuchale/adapter-vanilla'

const hanHeuristic = text => {
  if (!/\p{Script=Han}/u.test(text.body)) return false
  if (
    text.path?.some(step => step?.type === 'call' && typeof step.name === 'string' && step.name.startsWith('console.'))
  ) {
    return false
  }
  return 'message'
}

export default defineConfig({
  locales: ['zh-CN', 'en'],
  localesDir: '.wuchale-locales',
  adapters: {
    main: vueAdapter({
      files: {
        include: '../interweave/frontend/src/**/*.vue',
        ignore: ['../interweave/frontend/src/**/__tests__/**']
      },
      heuristic: hanHeuristic
    }),
    ts: vanillaAdapter({
      loader: 'custom',
      files: {
        include: '../interweave/frontend/src/**/*.ts',
        ignore: [
          '../interweave/frontend/src/**/__tests__/**',
          '../interweave/frontend/src/locales/**',
          '../interweave/frontend/src/i18n/**',
          '../interweave/frontend/src/**/*.d.ts',
          '../interweave/frontend/src/**/*.vue*'
        ]
      },
      heuristic: hanHeuristic,
      runtime: {
        initReactive: () => null,
        useReactive: false,
        plain: {
          wrapInit: expr => expr,
          wrapUse: () => '_w_load_(0)'
        },
        reactive: {
          wrapInit: expr => expr,
          wrapUse: () => '_w_load_(0)'
        }
      }
    })
  },
  dev: 'read',
  ai: null
})
