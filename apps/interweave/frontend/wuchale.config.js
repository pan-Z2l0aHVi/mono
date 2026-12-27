import { adapter as vueAdapter } from '@greypan/wuchale-vue'
import { defineConfig } from 'wuchale'
import { adapter as vanillaAdapter } from 'wuchale/adapter-vanilla'

// 源码文案以简体中文为主：只要包含汉字且不是 console.* 调试日志，就一律视为待翻译文案，
// 避免 defaultHeuristic 面向英文源码的规则误跳过「（…）」「https://... 或…」或原生弹窗标题等中文文案，
// 同时过滤掉 Interweave、English、CSS class、MIME 类型、事件名等固定英文标识。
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
  adapters: {
    main: vueAdapter({
      files: {
        include: [
          'src/**/*.vue',
          '../extensions/text-editor/src/**/*.vue',
          '../extensions/code-editor/src/**/*.vue',
          '../extensions/rich-text-editor/src/**/*.vue'
        ],
        ignore: ['**/__tests__/**']
      },
      heuristic: hanHeuristic
    }),
    ts: vanillaAdapter({
      // 使用受控的响应式 src/locales/ts.loader.js（Vue shallowRef），避免 wuchale CLI 覆盖。
      loader: 'custom',
      files: {
        include: 'src/**/*.ts',
        ignore: ['**/__tests__/**', 'src/locales/**', 'src/i18n/**', '**/*.d.ts', '**/*.vue*']
      },
      heuristic: hanHeuristic,
      // 跳过函数级局部 _w_runtime_ 缓存，直接通过 _w_load_(0) 读取当前响应式 runtime：
      // 1) 避免嵌套函数/闭包引用未声明或 TDZ 中的 _w_runtime_；
      // 2) 让 .ts 中的函数在 Vue computed 内部也能随语种切换即时响应式刷新。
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
