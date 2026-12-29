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
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot } from 'vite-plus'
import { playwright } from 'vite-plus/test/browser-playwright'
import { wuchale } from 'wuchale/vite'

import { createReactWebUiSeoOptions } from './seo-config.ts'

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
    // 只有 tsx 围栏带 load thunk：React 站把示例挂成真组件；Vue 源码只用于显示。
    codeblock: { moduleLangs: ['tsx'] }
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
                framework: 'react',
                thirdParty: [
                  '@tanstack/react-router',
                  'zustand',
                  'react-error-boundary',
                  'overlayscrollbars',
                  'overlayscrollbars-react'
                ]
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
      // 业务源码已改为 `@greypan/web-ui/components/*` 按需子路径导入，不再经根 barrel 带入全量
      // web-ui 依赖图；显式纳入 `webUiOptimizeDeps` 以避免冷缓存（CI fresh clone）下 browser 测试
      // 在中段才发现 web-ui 裸依赖并触发 Vite reload。
      // 冷缓存下 `react-dom/client` 同理会被 spec 直接 import 的生成代码块在中段触发预打包。
      include: [
        'react',
        'react-dom/client',
        '@tanstack/react-router',
        'overlayscrollbars',
        'overlayscrollbars-react',
        'react-error-boundary',
        'wuchale',
        'zustand',
        'zustand/react/shallow',
        ...withoutIconOptimizeDeps(webUiOptimizeDeps),
        ...(isTest ? ['@testing-library/react', 'axe-core'] : [])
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
            setupFiles: ['./src/__tests__/setup.ts'],
            include: ['src/**/*.spec.ts', 'src/**/*.spec.tsx'],
            exclude: ['src/**/*.browser.spec.ts', 'src/**/*.browser.spec.tsx']
          }
        },
        {
          extends: true,
          test: {
            name: 'browser',
            // 断点与 collapsed state 都是真实浏览器才成立的东西：jsdom 里 media query 是替身、
            // 工具类是一串不生效的字符串。这一档在 Chromium 里读回渲染结果。
            include: ['src/**/*.browser.spec.ts', 'src/**/*.browser.spec.tsx'],
            // 这一档同样要 act switch（spec 直接 import react 的 `act`）；但 setup.ts 里的
            // 滚动替身绝不能进真实浏览器——那会掩盖真实滚动行为，所以只挂 act-setup。
            setupFiles: ['./src/__tests__/act-setup.ts'],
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
      // 会跟着绑通配地址，别的进程占着 127.0.0.1 上的同号端口也不会失败，页面可能被导到对面那份
      // 服务器上。分配表与偏移见 docs/agents/build.md「浏览器测试端口与本地 HTTPS」。
      testPorts({ project: 'react-web-ui-demo', testName: 'browser' }),
      iconsDevPlugin(),
      // 壳文案编译期抽取/替换。wuchale 的 transform 声明了 `order: 'pre'`，所以无论它在这个数组里
      // 注册在哪，transform 都排在 React 插件（`enforce: 'pre'`）之前；它按 AST 改写源码并把文案
      // 换成运行时调用，JSX 一旦被 React 降级就再也认不出来了。
      wuchale({ configPath: fileURLToPath(new URL('./wuchale.config.js', import.meta.url)) }),
      // 文档：markdown 是唯一来源，dev 与 build 都由这个插件生成 `src/generated/**`。
      // 生成物同样受版本控制，测试档只判不改（不一致就让这次的测试红）；CI 在 Build 步之前还经
      // `check-generated` 任务以导出的配置只判不改地复验一次（Build 的写盘会把失步产物
      // 治愈，测试档的判据到那时永远空转）。
      mdToMetaTheme({ darkSelector: DARK_SELECTOR }),
      mdToMeta(mdToMetaOptions),
      tanstackRouter({
        target: 'react',
        routesDirectory: './src/pages',
        routeFileIgnorePrefix: '-',
        routeFileIgnorePattern: '__tests__',
        autoCodeSplitting: true,
        codeSplittingOptions: {
          // 首屏实际路由为 /home（由 / 重定向而来）：返回空分组保持同步不拆 chunk，其余路由自动拆分。
          splitBehavior: ({ routeId }) => (routeId === '/home/' ? [] : undefined)
        }
      }),
      // 顺序是硬的：这个插件按源码文本匹配 `<web-ui-*` 决定注入哪些自定义元素导入，而
      // React Compiler 的 transform 同样是 `enforce: 'pre'`，跑完就把 JSX 降成 `jsx(...)` /
      // `jsxDEV(...)` 调用、tag 文本不复存在。同一 enforce 档按注册顺序执行，所以它必须排在 `react()` 之前。
      unpluginWebComponents({
        tagPrefix: 'web-ui',
        packageName: '@greypan/web-ui',
        sideEffects: true
      }),
      // React Compiler 走 oxc 的 Rust 实现（`oxc-transform-react`，由这个选项按需加载），
      // 源码 transform 不经过 Babel。目标运行时是 React 19 自带的 `react/compiler-runtime`，
      // 不额外装 runtime 包。
      // `exclude` 也挡掉 workspace 链接包的 `dist`：那些路径经 realpath 解析后不在 `node_modules`
      // 里，默认 exclude 拦不住，Lit 的产物会被顺带当成 React 源码分析一遍。
      react({
        compiler: true,
        exclude: [/\/node_modules\//, /\/packages\/[^/]+\/dist\//]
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
      seoStaticPagesPlugin(createReactWebUiSeoOptions(undefined, base)),
      // dev/preview 用本机 mkcert 证书提供 HTTPS；测试档在证书存在时沿用同一份配置，
      // CI 没有本机证书时才回退 HTTP。准备步骤见 docs/agents/environment.md。
      devHttpsPlugin()
      // 这里没有 `@vitejs/plugin-legacy`：它在本 app 只做 modern polyfill 注入（`renderLegacyChunks`
      // 从来是关的），而注入的那批 core-js 模块是 babel usage 检测在打包后的第三方代码与文档字符串上
      // 的误报——产物里调用点为 0，`browserslist` 基线原生覆盖全部实际用到的 API。不装它顺带把 Babel
      // 留在依赖图外，加载体积少 17.66 KB gzip。真要补某个老 API 就在入口显式 import 对应模块。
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
