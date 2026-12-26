import { resolve } from 'node:path'

import { HOST_SHARED_RUNTIME_MODULES } from '@greypan/interweave-extension-sdk'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isVerbose = isCI || Boolean(process.env.MONO_VERBOSE_LOGS)
const isTurbo = Boolean(process.env.TURBO_HASH?.trim())

const HOST_SHARED_EXTERNALS = HOST_SHARED_RUNTIME_MODULES.map(item => item.specifier)

export default defineConfig(({ command, mode }) => ({
  logLevel: (command === 'serve' && mode !== 'test') || isVerbose ? 'info' : 'warn',
  plugins: [
    vue({
      template: {
        compilerOptions: {
          isCustomElement: tag => tag.startsWith('web-ui-') || tag.startsWith('WebUi')
        }
      }
    })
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
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only',
    env: { CI: isCI ? 'true' : '' },
    include: ['src/**/*.spec.ts'],
    ...(isTurbo ? { maxWorkers: 2 } : {})
  }
}))
