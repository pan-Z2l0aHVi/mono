import type { ExtensionHost } from '@greypan/interweave-extension-sdk'
import type { DefineComponent } from 'vue'

declare const CodeEditor: DefineComponent<{
  host: ExtensionHost
}>

export default CodeEditor
