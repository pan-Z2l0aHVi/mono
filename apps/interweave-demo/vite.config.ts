import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { mdToMetaTheme } from '@greypan/md-to-meta/vite'
import { vendorCodeSplittingGroups } from '@greypan/monorepo-kit/vite'
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiCodeSplittingGroups } from '@greypan/web-ui/vite'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import autoImport from 'unplugin-auto-import/vite'
import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite-plus'
import { VueRouterAutoImports } from 'vue-router/unplugin'
import vueRouter from 'vue-router/vite'
import { wuchale } from 'wuchale/vite'

const demoDir = path.dirname(fileURLToPath(import.meta.url))
const upstreamFrontendDir = path.resolve(demoDir, '../interweave/frontend')
const upstreamSrcDir = path.resolve(upstreamFrontendDir, 'src')
const upstreamRuntimeFile = path.resolve(upstreamSrcDir, 'services/runtime.ts').replaceAll('\\', '/')
const demoRuntimeFile = path.resolve(demoDir, 'src/runtime/runtime.ts').replaceAll('\\', '/')
const demoBindingsStubFile = path.resolve(demoDir, 'src/stubs/bindings.ts').replaceAll('\\', '/')

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isVerbose = isCI || Boolean(process.env.MONO_VERBOSE_LOGS)

function normalizePath(id: string): string {
  return id.split('?')[0].replaceAll('\\', '/')
}

function demoVirtualInterceptPlugin(): Plugin {
  return {
    name: 'interweave-demo-intercept',
    enforce: 'pre',
    resolveId(source, importer) {
      const normalizedSource = normalizePath(source)

      // 拦截所有 Wails 生成的 Go bindings 引用，转发到纯 JS stub
      if (normalizedSource.includes('/bindings/') || normalizedSource.endsWith('/bindings')) {
        return demoBindingsStubFile
      }

      // 拦截上游相对路径导入的 services/runtime（如 services/menu/* 中的 '../runtime'），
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
    }
  }
}

export default defineConfig(({ command, mode }) => ({
  root: upstreamFrontendDir,
  base: process.env.GITHUB_BASE_PATH ?? './',
  cacheDir: path.resolve(demoDir, 'node_modules/.vite'),
  publicDir: path.resolve(demoDir, 'public'),
  logLevel: (command === 'serve' && mode !== 'test') || isVerbose ? 'info' : 'warn',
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
        find: /^@\/services\/extensions$/,
        replacement: path.resolve(demoDir, 'src/runtime/extensions.ts')
      },
      {
        find: /^@\/services\/runtime$/,
        replacement: demoRuntimeFile
      },
      {
        find: /^@\/services\/menu(?:\/(state|tree))?$/,
        replacement: path.resolve(demoDir, 'src/runtime/menu.ts')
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
  test: {
    root: demoDir,
    include: ['src/**/*.spec.ts'],
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only',
    maxWorkers: isCI ? 2 : 1
  },
  server: {
    fs: {
      allow: [searchForWorkspaceRoot(demoDir)]
    }
  },
  plugins: [
    demoVirtualInterceptPlugin(),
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
    tailwindcss()
  ],
  css: {
    transformer: 'lightningcss'
  }
}))
