import { onDeactivated, watch, type Ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

import { mcpUiDrawerState, setMcpUiDrawerState } from '@/composables/use-mcp-ui-drawer-bridge'
import { createLibraryRuntime, type LibraryRuntime } from '@/services/library'

export interface UseWebPreviewSyncOptions {
  /** 变为 true 时触发关闭网页预览窗的状态源（如 PreviewDrawer、DetailDrawer、多选模式）。 */
  closeTriggers?: ReadonlyArray<Ref<boolean>>
  /** 可选的注入 runtime（单测使用）；默认调用 createLibraryRuntime()。 */
  runtime?: LibraryRuntime
}

export function useWebPreviewSync(options: UseWebPreviewSyncOptions): void {
  const runtime = options.runtime ?? createLibraryRuntime()

  const closePreview = () => {
    if (mcpUiDrawerState.kind === 'web_preview') {
      setMcpUiDrawerState('none')
    }
    void runtime.system.closeWebPreview?.()?.catch(() => {})
  }

  for (const trigger of options.closeTriggers ?? []) {
    watch(trigger, opened => {
      if (opened) {
        closePreview()
      }
    })
  }

  onBeforeRouteLeave(() => {
    closePreview()
  })

  onDeactivated(() => {
    closePreview()
  })
}
