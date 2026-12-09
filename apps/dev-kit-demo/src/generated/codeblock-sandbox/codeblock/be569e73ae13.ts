// vite.config.ts
import codeblockSandbox from '@greypan/codeblock-sandbox/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    codeblockSandbox({
      entries: [
        { id: 'counter', importPath: '/src/sandboxes/counter.ts' },
        { id: 'timer', importPath: '/src/sandboxes/timer.ts' }
      ],
      sandboxHtmlFile: 'sandbox/index.html',
      title: 'Interactive Sandbox',
      lang: 'en'
    })
  ]
})
