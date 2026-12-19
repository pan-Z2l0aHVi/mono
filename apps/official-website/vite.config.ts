import { fileURLToPath } from 'node:url'

import { vendorCodeSplittingGroups } from '@greypan/monorepo-kit/vite'
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiCodeSplittingGroups, webUiOptimizeDeps } from '@greypan/web-ui/vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot } from 'vite-plus'
import { wuchale } from 'wuchale/vite'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isVerbose = isCI || Boolean(process.env.MONO_VERBOSE_LOGS)

export default defineConfig({
  logLevel: isVerbose ? 'info' : 'warn',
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
              thirdParty: ['overlayscrollbars', 'overlayscrollbars-react']
            })
          ]
        }
      }
    }
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom/client',
      'overlayscrollbars',
      'overlayscrollbars-react',
      'wuchale',
      ...webUiOptimizeDeps
    ]
  },
  test: {
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only',
    maxWorkers: isCI ? 2 : undefined,
    env: { CI: isCI ? 'true' : '' },
    attachmentsDir: '.vitest-attachments',
    environment: 'jsdom',
    include: ['src/**/*.spec.ts', 'src/**/*.spec.tsx']
  },
  plugins: [
    wuchale({ configPath: fileURLToPath(new URL('./wuchale.config.js', import.meta.url)) }),
    unpluginWebComponents({
      tagPrefix: 'web-ui',
      packageName: '@greypan/web-ui',
      sideEffects: true
    }),
    react({
      compiler: true,
      exclude: [/\/node_modules\//, /\/packages\/[^/]+\/dist\//]
    }),
    tailwindcss()
  ],
  base: process.env.GITHUB_BASE_PATH || '/',
  css: {
    transformer: 'lightningcss'
  },
  server: {
    host: true,
    fs: {
      allow: [searchForWorkspaceRoot(process.cwd())]
    }
  }
})
