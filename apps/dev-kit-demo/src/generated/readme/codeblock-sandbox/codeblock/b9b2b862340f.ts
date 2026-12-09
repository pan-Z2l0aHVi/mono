import { defineSandboxHost, type HostPluginContext, withAutoHeight, withLoadTimeout } from '@greypan/codeblock-sandbox'
import { definePlugin } from '@greypan/js-kit'

const withPing = definePlugin<{ ping: () => string }, HostPluginContext>(ctx => ({
  ping: () => `instance:${ctx.getInstance()}`
}))

const host = defineSandboxHost({ sandboxId: 'counter' })
  .use(withAutoHeight())
  .use(withLoadTimeout(5000))
  .use(withPing)
  .make()

host.ping()
