import { createDelayedVisibility } from '@greypan/js-kit'
import { onScopeDispose, readonly, shallowRef, toValue, watch } from 'vue'
import type { MaybeRefOrGetter } from 'vue'

/**
 * 静态资源、接口与局部 loading / 骨架屏的通用防闪烁 Composable（基于 @greypan/js-kit）：
 * - `active` 在延迟阈值（默认 250ms）内回到 `false` 时，始终返回 `false`（零闪烁）；
 * - 一旦显示出来，至少维持最短可见时长（默认 300ms）再隐藏。
 */
export function useDelayedLoading(active: MaybeRefOrGetter<boolean>) {
  const controller = createDelayedVisibility()
  const visible = shallowRef(controller.getSnapshot().visible)
  const stop = controller.subscribe(() => {
    visible.value = controller.getSnapshot().visible
  })

  watch(
    () => toValue(active),
    isLoading => {
      if (isLoading) controller.start()
      else controller.done()
    },
    { immediate: true }
  )

  onScopeDispose(() => {
    stop()
    controller.dispose()
  })
  return readonly(visible)
}
