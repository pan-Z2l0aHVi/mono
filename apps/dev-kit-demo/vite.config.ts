import { fileURLToPath } from 'node:url'

import codeblockSandbox from '@greypan/codeblock-sandbox/vite'
import depsReload from '@greypan/deps-reload/vite'
import { tsToJs } from '@greypan/doc-demo-kit/ts-to-js'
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

import { createDevKitSeoOptions } from './seo-config.ts'

const DARK_SELECTOR = "web-ui-theme[resolved-appearance='dark']"

export const mdToMetaOptions: MdToMetaOptions[] = [
  {
    input: '../../packages/js-kit/docs/*.md',
    output: 'src/generated/js-kit',
    codeblock: { derive: tsToJs }
  },
  {
    input: '../../packages/browser-kit/docs/*.md',
    output: 'src/generated/browser-kit',
    codeblock: { derive: tsToJs }
  },
  {
    input: '../../packages/deps-reload/docs/*.md',
    output: 'src/generated/deps-reload',
    codeblock: { derive: tsToJs }
  },
  {
    input: '../../packages/unplugin-web-components/docs/*.md',
    output: 'src/generated/unplugin-web-components',
    codeblock: { derive: tsToJs }
  },
  {
    input: '../../packages/codeblock-sandbox/docs/*.md',
    output: 'src/generated/codeblock-sandbox',
    codeblock: { derive: tsToJs }
  },
  { input: '../../packages/js-kit/CHANGELOG.md', output: 'src/generated/changelog/js-kit' },
  { input: '../../packages/browser-kit/CHANGELOG.md', output: 'src/generated/changelog/browser-kit' },
  { input: '../../packages/deps-reload/CHANGELOG.md', output: 'src/generated/changelog/deps-reload' },
  {
    input: '../../packages/unplugin-web-components/CHANGELOG.md',
    output: 'src/generated/changelog/unplugin-web-components'
  },
  {
    input: '../../packages/codeblock-sandbox/CHANGELOG.md',
    output: 'src/generated/changelog/codeblock-sandbox'
  },
  { input: '../../packages/js-kit/README*.md', output: 'src/generated/readme/js-kit' },
  { input: '../../packages/browser-kit/README*.md', output: 'src/generated/readme/browser-kit' },
  { input: '../../packages/deps-reload/README*.md', output: 'src/generated/readme/deps-reload' },
  {
    input: '../../packages/unplugin-web-components/README*.md',
    output: 'src/generated/readme/unplugin-web-components'
  },
  {
    input: '../../packages/codeblock-sandbox/README*.md',
    output: 'src/generated/readme/codeblock-sandbox'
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
    optimizeDeps: {
      include: [
        ...withoutIconOptimizeDeps(webUiOptimizeDeps),
        'pinia',
        'vue',
        'vue-router',
        '@unhead/vue/client',
        'overlayscrollbars',
        'overlayscrollbars-vue',
        'wuchale',
        ...(isTest ? ['@vue/test-utils', 'axe-core'] : [])
      ]
    },
    build: {
      reportCompressedSize: isVerbose,
      rolldownOptions: {
        input: {
          main: fileURLToPath(new URL('./index.html', import.meta.url))
        },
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
      testPorts({ project: 'dev-kit-demo', testName: 'browser' }),
      iconsDevPlugin(),
      wuchale({ configPath: fileURLToPath(new URL('./wuchale.config.js', import.meta.url)) }),
      mdToMetaTheme({ darkSelector: DARK_SELECTOR }),
      mdToMeta(mdToMetaOptions),
      codeblockSandbox({ clientEntry: '/src/sandbox-client.ts' }),
      vueRouter({
        caseSensitive: false,
        exclude: ['**/-*/**', '**/__tests__/**'],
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
          extensions: ['.mjs', '.css']
        },
        {
          name: '@greypan/doc-demo-kit',
          path: '../../packages/doc-demo-kit',
          extensions: ['.mjs']
        },
        {
          name: '@greypan/codeblock-sandbox',
          path: '../../packages/codeblock-sandbox',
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
      seoStaticPagesPlugin(createDevKitSeoOptions(undefined, base)),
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
