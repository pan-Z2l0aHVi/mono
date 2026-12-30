import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'

import depsReload from '@greypan/deps-reload/vite'
import { iconsDevPlugin, withoutIconOptimizeDeps } from '@greypan/icons/vite'
import { mdToMetaTheme } from '@greypan/md-to-meta/vite'
import {
  baseTestConfig,
  resolveAppLogLevel,
  resolveBuildEnv,
  testPorts,
  vendorCodeSplittingGroups
} from '@greypan/monorepo-kit/vite'
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiCodeSplittingGroups, webUiOptimizeDeps } from '@greypan/web-ui/vite'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import wails from '@wailsio/runtime/plugins/vite'
import autoImport from 'unplugin-auto-import/vite'
import { defineConfig, searchForWorkspaceRoot } from 'vite-plus'
import { playwright } from 'vite-plus/test/browser-playwright'
import { VueRouterAutoImports } from 'vue-router/unplugin'
import vueRouter from 'vue-router/vite'
import { wuchale } from 'wuchale/vite'

import { interweaveExtensionsRuntimePlugin } from './extensions-vite-plugin'

// 从本包 manifest 派生所有外部运行时依赖：排除 workspace 内部包（由源码/dist 直接解析）与
// Wails runtime（自带虚拟模块插件），避免每次新增第三方依赖都在 CI 冷缓存的 browser test
// 中途触发 Vite re-optimize + iframe reload。
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  dependencies?: Record<string, string>
}
const externalRuntimeDeps = Object.keys(pkg.dependencies ?? {}).filter(
  name => !name.startsWith('@greypan/') && name !== '@wailsio/runtime'
)

const { isVerbose } = resolveBuildEnv()

const BROWSER_TOUCH_SPECS = [
  'src/__tests__/native-scrollbars.browser.spec.ts',
  'src/__tests__/resource-long-press.browser.spec.ts'
]

export default defineConfig(({ command, mode }) => {
  const isTest = mode === 'test' || Boolean(process.env.VITEST)
  return {
    logLevel: resolveAppLogLevel(command, mode),
    build: {
      reportCompressedSize: isVerbose,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              ...webUiCodeSplittingGroups(),
              ...vendorCodeSplittingGroups({
                framework: 'vue',
                thirdParty: ['@tanstack/vue-query', '@vueuse', 'overlayscrollbars', 'overlayscrollbars-vue', 'virtua']
              })
            ]
          }
        }
      }
    },
    define: {
      'process.env.VSCODE_TEXTMATE_DEBUG': 'false'
    },
    resolve: {
      tsconfigPaths: true,
      dedupe: ['vue']
    },
    optimizeDeps: {
      // file-based 路由把 `src/pages/**` 折进 `vue-router/vite` 生成的虚拟模块，且 browser test
      // project 的 spec 不经 `main.ts` 入口，冷缓存下容易在用例中途发现新依赖并触发 reload。
      // 这里统一纳入 web-ui 裸依赖、本包所有外部运行时依赖，以及 browser spec 专用上下文模块。
      include: [
        ...withoutIconOptimizeDeps(webUiOptimizeDeps),
        ...externalRuntimeDeps,
        'virtua/vue',
        // shiki/core 与纯 JS 引擎经 @greypan/md-to-meta/runtime 传递进来，不在本包 manifest 里；
        // 按深路径显式预构建，避免冷缓存 browser test 中途触发 re-optimize + reload，也不拉入全量 shiki。
        '@greypan/md-to-meta > shiki/core',
        '@greypan/md-to-meta > shiki/engine/javascript',
        '@greypan/md-to-meta > @shikijs/transformers',
        // @tanstack/query-core 与 ky 分别经 @tanstack/vue-query、@greypan/http 传递进来，
        // 显式纳入预构建避免冷缓存 browser test 中途触发 re-optimize + reload 导致并发 iframe 超时。
        '@tanstack/vue-query > @tanstack/query-core',
        '@greypan/http > ky',
        // 仅测试模式注入浏览器测试辅助依赖，避免日常 dev 预打包。
        ...(isTest
          ? [
              'vite-plus/test/browser',
              'vite-plus/test/browser-playwright/context',
              '@total-typescript/shoehorn',
              'axe-core'
            ]
          : [])
      ]
    },
    test: {
      ...baseTestConfig(),
      // <=2 核低配环境同时跑 jsdom + 双 Chromium project 容易触发渲染进程 OOM，收敛到单 worker。
      ...(availableParallelism() <= 2 ? { maxWorkers: 1 } : {}),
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
            include: ['src/**/*.browser.spec.ts'],
            // 触屏仿真会翻转整个页面的 hover / pointer 媒体查询，单独成 project 拿自己的页面，
            // 不与其他文件的 CSS hover 断言抢同一页。
            exclude: BROWSER_TOUCH_SPECS,
            // setup 补的是 jsdom 特有的 localStorage 漏洞，浏览器里有真实实现，不加载。
            setupFiles: ['./src/__tests__/browser-setup.ts', './src/i18n/__tests__/setup.ts'],
            browser: {
              enabled: true,
              headless: true,
              provider: playwright(),
              instances: [{ browser: 'chromium' }]
            }
          }
        },
        {
          extends: true,
          test: {
            // 输入能力仿真用例独立成 project，见 browser project 的 exclude 说明。
            name: 'browser-touch',
            include: BROWSER_TOUCH_SPECS,
            setupFiles: ['./src/__tests__/browser-setup.ts', './src/i18n/__tests__/setup.ts'],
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
    server: {
      host: true,
      port: Number(process.env.WAILS_VITE_PORT) || 9245,
      strictPort: true,
      fs: {
        allow: [searchForWorkspaceRoot(process.cwd())]
      }
    },
    plugins: [
      // browser project 的端口段由 testPorts() 写进上面那个 project 的 `test.api`，host 与
      // strictPort 一起给出：本包顶层 `server.host` 是 `true`（Wails dev server 要它），不显式钉
      // 回 loopback 时测试服务器会跟着绑通配地址。分配表与偏移见 docs/agents/build.md「浏览器测试端口与本地 HTTPS」。
      testPorts({ project: 'interweave-frontend', testName: 'browser' }),
      testPorts({ project: 'interweave-frontend-touch', testName: 'browser-touch' }),
      iconsDevPlugin(),
      wuchale({ configPath: fileURLToPath(new URL('./wuchale.config.js', import.meta.url)) }),
      // 预览抽屉的 markdown/代码样式：与生成产物同一份 renderCss（构建期落地，不经运行时注入 head）。
      mdToMetaTheme({ darkSelector: "web-ui-theme[resolved-appearance='dark']" }),
      vueRouter({
        // 显式保持不区分大小写，消除 vue-router/vite v5 默认变更提示 [VUE_ROUTER_B0030]。
        caseSensitive: false,
        exclude: ['**/-*/**', '**/__tests__/**'],
        // 首屏实际路由为 /library（由 / 重定向而来）：保持同步不拆 chunk，其余路由按页懒加载。
        importMode: filepath => (/[/\\]pages[/\\]library(?:[/\\]|$)/.test(filepath) ? 'sync' : 'async')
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
        ignore: ['h']
      }),
      wails('./bindings'),
      unpluginWebComponents({
        tagPrefix: 'web-ui',
        packageName: '@greypan/web-ui',
        sideEffects: true
      }),
      depsReload([
        // 包入口是 .mjs，默认的 .js 过滤匹配不到它
        { name: '@greypan/app-scrollbars', path: '../../../packages/app-scrollbars', extensions: ['.mjs', '.css'] },
        { name: '@greypan/asset-cdn', path: '../../../packages/asset-cdn', extensions: ['.mjs'] },
        { name: '@greypan/md-to-meta', path: '../../../packages/md-to-meta', extensions: ['.mjs'] },
        { name: '@greypan/route-progress', path: '../../../packages/route-progress', extensions: ['.mjs'] },
        { name: '@greypan/web-ui', path: '../../../packages/web-ui' },
        { name: '@greypan/http', path: '../../../packages/http' },
        { name: '@greypan/js-kit', path: '../../../packages/js-kit' },
        { name: '@greypan/browser-kit', path: '../../../packages/browser-kit' },
        { name: '@greypan/interweave-extension-sdk', path: '../../../packages/interweave-extension-sdk' }
      ]),
      interweaveExtensionsRuntimePlugin({
        extensionsRoot: fileURLToPath(new URL('../extensions', import.meta.url))
      }),
      tailwindcss()
    ],
    css: {
      transformer: 'lightningcss'
    }
  }
})
