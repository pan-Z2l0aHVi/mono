import './assets/sandbox.css'

import { mountSandboxClient } from '@greypan/codeblock-sandbox/client'
import manifest from 'virtual:codeblock-sandbox/manifest'

void mountSandboxClient(manifest, {
  injectBaseStyle: false
})
