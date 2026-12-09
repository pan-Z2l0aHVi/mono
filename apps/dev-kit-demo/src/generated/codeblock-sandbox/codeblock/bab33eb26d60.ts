import { createSandboxHost } from '@greypan/codeblock-sandbox'

const host = createSandboxHost({
  baseUrl: '/',
  sandboxId: 'counter',
  initialTheme: 'light',
  loadTimeout: { ms: 8000 },
  consoleBridge: {
    onConsole: entry => {
      console.log(`[${entry.level}]`, ...entry.args)
    }
  }
})

const iframe = document.createElement('iframe')
iframe.src = host.getSnapshot().src
document.body.append(iframe)

const detach = host.attach(iframe)

// Switch theme without reloading
host.setTheme('dark')

// Clean up when unmounting
// detach()
// host.dispose()
