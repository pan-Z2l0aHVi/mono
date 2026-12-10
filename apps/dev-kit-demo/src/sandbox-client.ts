import './assets/sandbox.css'
import '@greypan/web-ui'

import { mountSandboxClient } from '@greypan/codeblock-sandbox/client'
import manifest from 'virtual:codeblock-sandbox/manifest'

void mountSandboxClient(manifest, {
  injectBaseStyle: false,
  wrapBodyContent: true
})
