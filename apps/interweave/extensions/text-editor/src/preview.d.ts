import type { ExtensionHost } from '@greypan/interweave-extension-sdk'
import type { DefineComponent } from 'vue'

declare const PlainTextEditor: DefineComponent<{
  host: ExtensionHost
}>

export default PlainTextEditor
