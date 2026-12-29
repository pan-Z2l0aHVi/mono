import { fileURLToPath } from 'node:url'

import depsReload from '@greypan/deps-reload/vite'
import { iconsDevPlugin, withoutIconOptimizeDeps } from '@greypan/icons/vite'
import { mdToMetaTheme, mdToMeta, type MdToMetaOptions } from '@greypan/md-to-meta/vite'
import {
  baseTestConfig,
  devHttpsPlugin,
  preloadChunksPlugin,
  resolveAppLogLevel,
  resolveBuildEnv,
  seoStaticPagesPlugin,
  testPorts,
  vendorCodeSplittingGroups
} from '@greypan/monorepo-kit/vite'
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiCodeSplittingGroups, webUiOptimizeDeps } from '@greypan/web-ui/vite'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import autoImport from 'unplugin-auto-import/vite'
import { defineConfig, searchForWorkspaceRoot } from 'vite-plus'
import { playwright } from 'vite-plus/test/browser-playwright'
import { VueRouterAutoImports } from 'vue-router/unplugin'
import vueRouter from 'vue-router/vite'
import { wuchale } from 'wuchale/vite'

import { createVueWebUiSeoOptions } from './seo-config.ts'

// 深浅外观源是 web-ui-theme 的派生属性；切外观不需要重新生成高亮 HTML。
const DARK_SELECTOR = "web-ui-theme[resolved-appearance='dark']"

// 具名导出供 scripts/checks/check-md-to-meta-artifacts.mjs 复用：CI 在 Build 步之前以这份配置
// 只判不改地校验生成物。配置以这里的具名导出为准，不另抄。
export const mdToMetaOptions: MdToMetaOptions[] = [
  {
    // 组件文档与 changelog 使用同一 output；引擎按文件名产出 meta 模块，`.CN.md` 与 `.md` 各自独立（不做语种解释）。
    input: ['../../packages/web-ui/docs/*.md', '../../packages/web-ui/CHANGELOG.md'],
    // 组件文档的中英文两份语料落在同一目录，由宿主按文件名里的 `.CN` 判定语种。
    output: 'src/generated',
    // 只有 vue 围栏带 load thunk：Vue 站把示例挂成真 SFC；React 源码只用于显示。
    codeblock: { moduleLangs: ['vue'] }
  },
  // README 里的框架代码是说明片段，不作为可运行示例加载。
  {
    input: '../../packages/web-ui/README*.md',
    output: 'src/generated/readme'
  }
]

const { isVerbose } = resolveBuildEnv()
const base = process.env.GITHUB_BASE_PATH || '/'

export default defineConfig(({ command, mode }) => {
  const isTest = mode === 'test' || Boolean(process.env.VITEST)
  return {
    logLevel: resolveAppLogLevel(command, mode),
    resolve: {
      tsconfigPaths: true
    },
    build: {
      reportCompressedSize: isVerbose,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              ...webUiCodeSplittingGroups(),
              ...vendorCodeSplittingGroups({
                framework: 'vue',
                thirdParty: ['@unhead', 'overlayscrollbars', 'overlayscrollbars-vue']
              })
            ]
          }
        }
      }
    },
    optimizeDeps: {
      // browser 运行时需要的 `vitest > expect-type` 由 vitest 5 自己注入。`vitest` 随
      // `vite-plus` 安装，本包不单独声明（也不要在 optimizeDeps 里补），那条链从 vite-plus
      // 的依赖位置解析。
      //
      // web-ui 那一半由 `@greypan/web-ui/vite` 提供，跟随组件库自己的运行时依赖，不要在这里抄一份。
      //
      // `pinia` 必须显式列出，判据是「摘掉就红」而不是「留着没坏处」：把它从这份清单里删掉并清掉依赖
      // 缓存，浏览器档会在跑途中收到 `dependency optimized: pinia` →
      // `optimized dependencies changed. reloading`，vitest 跟着报 `Vite unexpectedly reloaded a test`，
      // 37 条里红 8 条，报 `TypeError: Cannot define property form, object is not extensible`
      // （`drawer` 同一条），栈停在 `useTemplateRef`；把这条加回来同一批用例全绿。
      //
      // 为什么测试里碰得到它：pinia 由 `src/main.ts` 与 `src/stores/ui.ts` 引入，在依赖图里可达；
      // 显式加入 optimizeDeps.include 避免冷缓存跑浏览器测试时 mid-run 重打包触发重载。
      //
      // 机制（下面是解释，不是本文件验证过的判据）：重打包让页面同时存在两份 Vue runtime，dev 模式下
      // 冻结的 `EMPTY_OBJ` 两边不是同一个对象，`i.refs === EMPTY_OBJ` 认不出对面那份，转而往对面那份
      // 冻结对象上 `defineProperty`，带模板 ref 的示例整块挂不上。
      include: [
        'pinia',
        'vue',
        'vue-router',
        '@unhead/vue/client',
        'overlayscrollbars',
        'overlayscrollbars-vue',
        'wuchale',
        ...withoutIconOptimizeDeps(webUiOptimizeDeps),
        ...(isTest ? ['@vue/test-utils', 'axe-core'] : [])
      ]
    },
    test: {
      ...baseTestConfig(),
      projects: [
        {
          extends: true,
          test: {
            name: 'jsdom',
            environment: 'jsdom',
            setupFiles: ['./src/__tests__/setup.ts', './src/i18n/__tests__/setup.ts'],
            include: ['src/**/*.spec.ts'],
            exclude: ['src/**/*.browser.spec.ts']
          }
        },
        {
          extends: true,
          test: {
            name: 'browser',
            setupFiles: ['./src/i18n/__tests__/setup.ts'],
            // 断点与 collapsed state 都是真实浏览器才成立的东西：jsdom 里 media query 是替身、
            // 工具类是一串不生效的字符串。这一档在 Chromium 里读回渲染结果。
            include: ['src/**/*.browser.spec.ts'],
            browser: {
              enabled: true,
              headless: true,
              provider: playwright(),
              instances: [{ browser: 'chromium' }]
            }
          }
        }
      ]
    },
    plugins: [
      // browser project 的端口段由 testPorts() 写进上面那个 project 的 `test.api`，host 与
      // strictPort 一起给出：本应用顶层 `server.host` 是 `true`，不显式钉回 loopback 时测试服务器
      // 会跟着绑通配地址。分配表与偏移见 docs/agents/build.md「浏览器测试端口与本地 HTTPS」。
      testPorts({ project: 'vue-web-ui-demo', testName: 'browser' }),
      iconsDevPlugin(),
      wuchale({ configPath: fileURLToPath(new URL('./wuchale.config.js', import.meta.url)) }),
      // 文档：markdown 是唯一来源，dev 与 build 都由这个插件生成 `src/generated/**`。
      // 生成物同样受版本控制，测试档只判不改（不一致就让这次的测试红）；CI 在 Build 步之前还经
      // `check-generated` 任务以导出的配置只判不改地复验一次（Build 的写盘会把失步产物
      // 治愈，测试档的判据到那时永远空转）。
      mdToMetaTheme({ darkSelector: DARK_SELECTOR }),
      mdToMeta(mdToMetaOptions),
      vueRouter({
        // 显式保持不区分大小写，消除 vue-router/vite v5 默认变更提示 [VUE_ROUTER_B0030]。
        caseSensitive: false,
        exclude: ['**/-*/**', '**/__tests__/**'],
        // 首屏是 /home（由 / 重定向而来，不是文件名 index），保持同步；其余页面各自拆 chunk，
        // 由路由守卫在跳转前预加载。正则同时兼容正反斜杠路径。
        importMode: filepath => (/[/\\]pages[/\\]home(?:[/\\]|$)/.test(filepath) ? 'sync' : 'async')
      }),
      vue({
        template: {
          compilerOptions: {
            isCustomElement: tag => tag.startsWith('web-ui-') || tag.startsWith('WebUi')
          }
        }
      }),
      autoImport({
        dts: true,
        imports: ['vue', VueRouterAutoImports],
        // 禁止 auto-import 自动导入 Vue 的 h 方法，防止与 Lit 的 h 冲突
        ignore: ['h'],
        exclude: [/src[/\\]generated[/\\]/, /node_modules/]
      }),
      unpluginWebComponents({
        tagPrefix: 'web-ui',
        packageName: '@greypan/web-ui',
        sideEffects: true
      }),
      depsReload([
        {
          name: '@greypan/app-scrollbars',
          path: '../../packages/app-scrollbars',
          // 包入口是 .mjs，默认的 .js 过滤匹配不到它
          extensions: ['.mjs', '.css']
        },
        {
          name: '@greypan/doc-demo-kit',
          path: '../../packages/doc-demo-kit',
          extensions: ['.mjs']
        },
        {
          name: '@greypan/md-to-meta',
          path: '../../packages/md-to-meta',
          extensions: ['.mjs']
        },
        {
          name: '@greypan/route-progress',
          path: '../../packages/route-progress',
          extensions: ['.mjs']
        },
        {
          name: '@greypan/web-ui',
          path: '../../packages/web-ui'
        },
        {
          name: '@greypan/js-kit',
          path: '../../packages/js-kit'
        },
        {
          name: '@greypan/browser-kit',
          path: '../../packages/browser-kit'
        }
      ]),
      tailwindcss(),
      preloadChunksPlugin({ patterns: [/(?:^|\/)main\.0\.zh-CN\.compiled-[^/]+\.js$/] }),
      seoStaticPagesPlugin(createVueWebUiSeoOptions(undefined, base)),
      // dev/preview 用本机 mkcert 证书提供 HTTPS；测试档在证书存在时沿用同一份配置，
      // CI 没有本机证书时才回退 HTTP。准备步骤见 docs/agents/environment.md。
      devHttpsPlugin()
    ],
    base,
    css: {
      transformer: 'lightningcss'
    },
    server: {
      host: true,
      fs: {
        allow: [searchForWorkspaceRoot(process.cwd())]
      }
    }
  }
})
