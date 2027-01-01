import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import depsReload from '@greypan/deps-reload/vite'
import { iconsDevPlugin, withoutIconOptimizeDeps } from '@greypan/icons/vite'
import { mdToMetaTheme } from '@greypan/md-to-meta/vite'
import {
  baseTestConfig,
  resolveAppLogLevel,
  resolveBuildEnv,
  vendorCodeSplittingGroups
} from '@greypan/monorepo-kit/vite'
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiCodeSplittingGroups, webUiOptimizeDeps } from '@greypan/web-ui/vite'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import autoImport from 'unplugin-auto-import/vite'
import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite-plus'
import { VueRouterAutoImports } from 'vue-router/unplugin'
import vueRouter from 'vue-router/vite'
import { wuchale } from 'wuchale/vite'

import { interweaveExtensionsRuntimePlugin } from '../interweave/frontend/extensions-vite-plugin'

import { demoSeoMetaPlugin } from './src/seo-meta'
import { demoUpstreamPublicAssetsPlugin } from './src/upstream-public-assets'

const demoDir = path.dirname(fileURLToPath(import.meta.url))
const upstreamFrontendDir = path.resolve(demoDir, '../interweave/frontend')
const upstreamSrcDir = path.resolve(upstreamFrontendDir, 'src')
const upstreamRuntimeFile = path.resolve(upstreamSrcDir, 'services/runtime.ts').replaceAll('\\', '/')
const demoRuntimeFile = path.resolve(demoDir, 'src/runtime/runtime.ts').replaceAll('\\', '/')

// Vite 依赖预打包基于 config.root（upstreamFrontendDir）解析，因此从上游 manifest 派生外部运行时依赖。
const upstreamPkg = JSON.parse(readFileSync(path.resolve(upstreamFrontendDir, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>
}
const externalRuntimeDeps = Object.keys(upstreamPkg.dependencies ?? {}).filter(
  name => !name.startsWith('@greypan/') && name !== '@wailsio/runtime'
)

const EMPTY_EVENTCREATE_VIRTUAL_ID = '\0demo-empty-eventcreate'
const EVENTCREATE_SUFFIX_RE = /\/wails\/v3\/internal\/eventcreate(?:\.(?:js|ts))?$/

const { isVerbose } = resolveBuildEnv()

function normalizePath(id: string): string {
  return id.split('?')[0].replaceAll('\\', '/')
}

function demoVirtualInterceptPlugin(): Plugin {
  return {
    name: 'interweave-demo-intercept',
    enforce: 'pre',
    resolveId(source, importer) {
      const normalizedSource = normalizePath(source)

      // 仅拦截 Wails 事件工厂副作用（bindings/events/index.ts -> eventcreate.js），
      // 避免无意义拉入 ~91.7KB 未使用的 models.ts createFrom 工厂代码。
      if (EVENTCREATE_SUFFIX_RE.test(normalizedSource)) {
        return EMPTY_EVENTCREATE_VIRTUAL_ID
      }

      // 拦截上游相对路径导入的 services/runtime（如 services/extensions、services/menu/* 中的 '../runtime'），
      // 同时豁免 demo 自身 runtime.ts 对上游 runtime.ts 的 re-export，避免自循环。
      if (importer) {
        const normalizedImporter = normalizePath(importer)
        if (normalizedImporter !== demoRuntimeFile && normalizedSource.startsWith('.')) {
          const resolved = path.resolve(path.dirname(normalizedImporter), normalizedSource).replaceAll('\\', '/')
          if (resolved === upstreamRuntimeFile || `${resolved}.ts` === upstreamRuntimeFile) {
            return demoRuntimeFile
          }
        }
      }

      return null
    },
    load(id) {
      if (id === EMPTY_EVENTCREATE_VIRTUAL_ID) {
        return 'export {}'
      }
      return null
    }
  }
}

export default defineConfig(({ command, mode }) => ({
  root: upstreamFrontendDir,
  base: process.env.GITHUB_BASE_PATH ?? './',
  cacheDir: path.resolve(demoDir, 'node_modules/.vite'),
  publicDir: path.resolve(demoDir, 'public'),
  logLevel: resolveAppLogLevel(command, mode),
  define: {
    'process.env.VSCODE_TEXTMATE_DEBUG': 'false'
  },
  build: {
    outDir: path.resolve(demoDir, 'dist'),
    emptyOutDir: true,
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
  resolve: {
    tsconfigPaths: false,
    dedupe: ['vue'],
    alias: [
      {
        find: /^@\/locales\/(.*)$/,
        replacement: path.resolve(demoDir, '.wuchale-locales/$1')
      },
      {
        find: /^@\/services\/library$/,
        replacement: path.resolve(demoDir, 'src/runtime/library.ts')
      },
      {
        find: /^@\/services\/settings$/,
        replacement: path.resolve(demoDir, 'src/runtime/settings.ts')
      },
      {
        find: /^@\/services\/runtime$/,
        replacement: demoRuntimeFile
      },
      {
        find: /^@\/services\/extensions$/,
        replacement: path.resolve(demoDir, 'src/runtime/extensions.ts')
      },
      {
        // demo 未声明 @greypan/interweave-ext-rich-text-editor 依赖，直接指向工作区源码预览入口，
        // 避免修改 demo package.json 与 lockfile，同时保证富文本扩展可被 builtin-components 懒加载。
        find: /^@greypan\/interweave-ext-rich-text-editor\/preview$/,
        replacement: path.resolve(demoDir, '../interweave/extensions/rich-text-editor/src/preview.vue')
      },
      {
        find: '@wailsio/runtime',
        replacement: path.resolve(demoDir, 'src/stubs/wails-runtime.ts')
      },
      {
        find: '@',
        replacement: upstreamSrcDir
      }
    ]
  },
  optimizeDeps: {
    include: [
      ...withoutIconOptimizeDeps(webUiOptimizeDeps),
      ...externalRuntimeDeps,
      'virtua/vue',
      '@greypan/md-to-meta > shiki/core',
      '@greypan/md-to-meta > shiki/engine/javascript',
      '@greypan/md-to-meta > @shikijs/transformers'
    ]
  },
  test: {
    ...baseTestConfig(),
    root: demoDir,
    include: ['src/**/*.spec.ts']
  },
  server: {
    fs: {
      allow: [searchForWorkspaceRoot(demoDir)]
    }
  },
  plugins: [
    iconsDevPlugin(),
    demoVirtualInterceptPlugin(),
    demoSeoMetaPlugin(),
    demoUpstreamPublicAssetsPlugin({ upstreamPublicDir: path.resolve(upstreamFrontendDir, 'public') }),
    wuchale({ configPath: path.resolve(demoDir, 'wuchale.config.js') }),
    mdToMetaTheme({ darkSelector: "web-ui-theme[resolved-appearance='dark']" }),
    vueRouter({
      root: upstreamFrontendDir,
      routesFolder: path.resolve(upstreamSrcDir, 'pages'),
      dts: false,
      caseSensitive: false,
      exclude: ['**/-*/**', '**/__tests__/**'],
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
      dts: false,
      imports: ['vue', VueRouterAutoImports],
      ignore: ['h']
    }),
    unpluginWebComponents({
      tagPrefix: 'web-ui',
      packageName: '@greypan/web-ui',
      sideEffects: true
    }),
    depsReload([
      {
        name: '@greypan/app-scrollbars',
        path: path.resolve(demoDir, '../../packages/app-scrollbars'),
        extensions: ['.mjs', '.css']
      },
      {
        name: '@greypan/asset-cdn',
        path: path.resolve(demoDir, '../../packages/asset-cdn'),
        extensions: ['.mjs']
      },
      {
        name: '@greypan/md-to-meta',
        path: path.resolve(demoDir, '../../packages/md-to-meta'),
        extensions: ['.mjs']
      },
      {
        name: '@greypan/route-progress',
        path: path.resolve(demoDir, '../../packages/route-progress'),
        extensions: ['.mjs']
      },
      { name: '@greypan/web-ui', path: path.resolve(demoDir, '../../packages/web-ui') },
      { name: '@greypan/http', path: path.resolve(demoDir, '../../packages/http') },
      { name: '@greypan/js-kit', path: path.resolve(demoDir, '../../packages/js-kit') },
      { name: '@greypan/browser-kit', path: path.resolve(demoDir, '../../packages/browser-kit') },
      {
        name: '@greypan/interweave-extension-sdk',
        path: path.resolve(demoDir, '../../packages/interweave-extension-sdk')
      }
    ]),
    interweaveExtensionsRuntimePlugin({
      extensionsRoot: path.resolve(demoDir, '../interweave/extensions')
    }),
    tailwindcss()
  ],
  css: {
    transformer: 'lightningcss'
  }
}))
