import { defineSandboxHost, type HostPluginContext, withAutoHeight } from '@greypan/codeblock-sandbox'
import { definePlugin } from '@greypan/js-kit'

const withPing = definePlugin<{ ping: () => string }, HostPluginContext>(ctx => ({
  ping: () => `instance:${ctx.getInstance()}`
}))

const host = defineSandboxHost({ sandboxId: 'counter' }).use(withAutoHeight()).use(withPing).make()

host.ping()
