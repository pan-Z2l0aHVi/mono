import type { ExtensionHost } from '@greypan/interweave-extension-sdk'
import type { DefineComponent } from 'vue'

declare const RichTextEditor: DefineComponent<{
  host: ExtensionHost
}>

export default RichTextEditor
