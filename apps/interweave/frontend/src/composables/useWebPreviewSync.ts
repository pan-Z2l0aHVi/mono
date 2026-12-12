import { onBeforeUnmount, onDeactivated, onMounted, watch, type Ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

import { createLibraryRuntime, type LibraryRuntime } from '@/services/library'

export interface UseWebPreviewSyncOptions {
  /** 当前页面激活的资源 ID（变更且非空时通知后端，未 Pin 且与预览窗源资源不同则自动关闭）。 */
  activeResourceId: Ref<string | null | undefined>
  /** 变为 true 时触发关闭未 Pin 预览窗的状态源（如 PreviewDrawer、DetailDrawer、多选模式）。 */
  closeTriggers?: ReadonlyArray<Ref<boolean>>
  /** 可选的列表/画廊容器：仅在 focusin 落到带 data-resource-id 的具体项时通知，点击空白处不关闭。 */
  containerRef?: Ref<HTMLElement | null>
  /** 可选的注入 runtime（单测使用）；默认调用 createLibraryRuntime()。 */
  runtime?: LibraryRuntime
}

export function useWebPreviewSync(options: UseWebPreviewSyncOptions): void {
  const runtime = options.runtime ?? createLibraryRuntime()

  const notifyFocused = (resourceId: string | null | undefined) => {
    const trimmed = resourceId?.trim()
    if (!trimmed) return
    void runtime.system.notifyWebPreviewFocusedResource?.(trimmed)?.catch(() => {})
  }

  const closeIfUnpinned = () => {
    void runtime.system.closeWebPreviewIfUnpinned?.()?.catch(() => {})
  }

  watch(options.activeResourceId, (next, prev) => {
    if (next && next !== prev) {
      notifyFocused(next)
    }
  })

  for (const trigger of options.closeTriggers ?? []) {
    watch(trigger, opened => {
      if (opened) {
        closeIfUnpinned()
      }
    })
  }

  const handleFocusIn = (event: FocusEvent) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const item = target.closest<HTMLElement>('[data-resource-id]')
    const id = item?.dataset.resourceId?.trim()
    if (id) {
      notifyFocused(id)
    }
  }

  onMounted(() => {
    options.containerRef?.value?.addEventListener('focusin', handleFocusIn)
  })

  onBeforeUnmount(() => {
    options.containerRef?.value?.removeEventListener('focusin', handleFocusIn)
  })

  onBeforeRouteLeave(() => {
    closeIfUnpinned()
  })

  onDeactivated(() => {
    closeIfUnpinned()
  })
}
