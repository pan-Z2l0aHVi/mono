import { mountSandboxClient, type SandboxManifest } from '@greypan/codeblock-sandbox/client'
// In a Vite app, use: import manifest from 'virtual:codeblock-sandbox/manifest'
const manifest: SandboxManifest = {
  counter: () => Promise.resolve({})
}

const handle = await mountSandboxClient(manifest, {
  extraStyle: 'body { font-family: Inter, sans-serif; }',
  execute: async (mod, ctx) => {
    const entry = (mod as { default?: (el: HTMLElement) => void | Promise<void> }).default
    if (typeof entry === 'function') {
      await entry(ctx.container)
    }
  }
})
