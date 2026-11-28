import { adapter as vueAdapter } from '@greypan/wuchale-vue'
import { defaultHeuristic, defineConfig } from 'wuchale'
import { adapter as vanillaAdapter } from 'wuchale/adapter-vanilla'

// 源码文案以简体中文为主，只抽取含汉字的文本，避免把 Interweave、English、CSS class、
// MIME 类型或事件名等固定英文标识当成待翻译条目。
const hanHeuristic = (text, file) => (/\p{Script=Han}/u.test(text.body) ? defaultHeuristic(text, file) : false)

export default defineConfig({
  locales: ['zh-CN', 'en'],
  adapters: {
    main: vueAdapter({
      files: {
        include: 'src/**/*.vue',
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
