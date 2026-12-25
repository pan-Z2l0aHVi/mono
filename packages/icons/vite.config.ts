import { resolve } from 'node:path'

import { defineConfig } from 'vite-plus'

import { generateIcons } from './scripts/generate-icons'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isVerbose = isCI || Boolean(process.env.MONO_VERBOSE_LOGS)

export default defineConfig({
  pack: {
    logLevel: isVerbose ? 'info' : 'warn',
    report: isVerbose,
    entry: {
      index: resolve(import.meta.dirname, 'src/index.ts')
    },
    unbundle: true,
    treeshake: false,
    root: resolve(import.meta.dirname, 'src'),
    platform: 'neutral',
    target: ['chrome111', 'edge111', 'safari16.4', 'ios16.4', 'firefox128'],
    fixedExtension: false,
    sourcemap: !isCI,
    dts: {
      sourcemap: !isCI
    },
    tsconfig: './tsconfig.app.json',
    deps: {
      neverBundle: ['@iconify/types']
    },
    plugins: [
      {
        name: 'generate-icons',
        async buildStart() {
          const count = await generateIcons(import.meta.dirname)
          this.info(`generated ${count} icons`)
        }
      }
    ]
  }
})
