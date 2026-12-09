import {
  type ClientPluginContext,
  defineSandboxClient,
  type SandboxManifest,
  withClientConsoleBridge
} from '@greypan/codeblock-sandbox/client'
import { definePlugin } from '@greypan/js-kit'

const manifest: SandboxManifest = {
  counter: () => Promise.resolve({})
}

const withCustomRpc = definePlugin<{ ping: () => string }, ClientPluginContext>(ctx => ({
  ping: () => ctx.getId()
}))

const client = await defineSandboxClient(manifest)
  .use(withClientConsoleBridge({ onlyIfRequested: true }))
  .use(withCustomRpc)
  .start()
