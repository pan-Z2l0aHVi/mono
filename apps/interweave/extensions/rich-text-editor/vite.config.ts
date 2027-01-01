import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { HOST_SHARED_RUNTIME_MODULES } from '@greypan/interweave-extension-sdk'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isTestVerbose = !['', '0', 'false'].includes(process.env.MONO_VERBOSE_LOGS ?? '')
const isVerbose = isCI || isTestVerbose
const isTurbo = Boolean(process.env.TURBO_HASH?.trim())

const HOST_SHARED_EXTERNALS = HOST_SHARED_RUNTIME_MODULES.map(item => item.specifier)

/**
 * 独立 ESM 扩展入口（`dist/index.mjs`）由宿主通过动态 `import()` 加载，宿主不会自动加载
 * 同目录的独立 `.css` 产物。构建期将 scoped CSS 内联为幂等 `<style>` 注入语句，确保本地导入
 * 与远程发布包均自带完整排版样式。
 */
function inlineCssIntoEntryPlugin(styleId: string): Plugin {
  let outDir = 'dist'
  return {
    name: 'interweave-ext-inline-css',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const cssFiles = readdirSync(outDir)
        .filter(name => name.endsWith('.css'))
        .sort()
      if (cssFiles.length === 0) return
      const entryPath = resolve(outDir, 'index.mjs')
      const cssText = cssFiles
        .map(name => readFileSync(resolve(outDir, name), 'utf8').trim())
        .filter(Boolean)
        .join('\n')
      const entryCode = readFileSync(entryPath, 'utf8')
      const injector = `if(typeof document!=='undefined'){let s=document.querySelector('style[data-interweave-ext-style="${styleId}"]');if(!s){s=document.createElement('style');s.setAttribute('data-interweave-ext-style','${styleId}');document.head.appendChild(s);}s.textContent=${JSON.stringify(cssText)};}\n`
      writeFileSync(entryPath, `${injector}${entryCode}`, 'utf8')
      for (const name of cssFiles) {
        unlinkSync(resolve(outDir, name))
      }
    }
  }
}

export default defineConfig(({ command, mode }) => ({
  logLevel: (command === 'serve' && mode !== 'test') || isVerbose ? 'info' : 'warn',
  plugins: [
    vue({
      template: {
        compilerOptions: {
          isCustomElement: tag => tag.startsWith('web-ui-') || tag.startsWith('WebUi')
        }
      }
    }),
    inlineCssIntoEntryPlugin('rich-text-editor')
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    lib: {
      entry: resolve(import.meta.dirname, 'src/index.ts'),
      formats: ['es'],
      fileName: () => 'index.mjs'
    },
    rolldownOptions: {
      external: HOST_SHARED_EXTERNALS,
      output: {
        chunkFileNames: 'chunks/[name]-[hash].mjs'
      }
    }
  },
  test: {
    environment: 'jsdom',
    reporters: isTestVerbose ? ['default'] : ['agent'],
    silent: isTestVerbose ? false : 'passed-only',
    env: { CI: isCI ? 'true' : '' },
    include: ['src/**/*.spec.ts'],
    ...(isTurbo ? { maxWorkers: 2 } : {})
  }
}))
