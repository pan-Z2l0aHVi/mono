import { defineAsyncComponent, type Component } from 'vue'

type BuiltinVueModuleLoader = () => Promise<{ default: Component }>

const BUILTIN_VUE_SLOT_LOADERS: Record<string, BuiltinVueModuleLoader> = {
  'builtin.code-editor:preview': () => import('@greypan/interweave-ext-code-editor/preview'),
  'builtin.document-editor:preview': () => import('@greypan/interweave-ext-text-editor/preview'),
  'builtin.rich-text-editor:preview': () => import('@greypan/interweave-ext-rich-text-editor/preview')
}

export function resolveBuiltinAsyncComponent(
  extensionId: string,
  slotName: string,
  callbacks?: {
    onLoaded?: () => void
    onError?: (error: Error) => void
  }
): Component | null {
  const loader = BUILTIN_VUE_SLOT_LOADERS[`${extensionId}:${slotName}`]
  if (!loader) return null
  return defineAsyncComponent({
    async loader() {
      const mod = await loader()
      callbacks?.onLoaded?.()
      return mod
    },
    onError(error, _retry, fail) {
      fail()
      callbacks?.onError?.(error instanceof Error ? error : new Error(String(error)))
    }
  })
}
